import type { ImportedPlay, PlayImportSource, PlayImportStatusDto } from '@onboard/shared';
import { and, count, eq, gte, lt, ne, or, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { bggPlaySyncs, importedPlays } from '../../db/schema/index.js';
import { ApiError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { BggError, type BggErrorCode, type BggPlaysSource } from './bgg-client.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_RUN_MS = 30 * 60 * 1000;
const RESYNC_WINDOW_DAYS = 60;
const MAX_PAGES = 200;
const PAGE_DELAY_MS = 5_000;
const INSERT_CHUNK = 500;

const SYNC_ERRORS: Record<BggErrorCode, string> = {
  USER_NOT_FOUND: 'Không tìm thấy username BGG này.',
  UNAUTHORIZED: 'BGG từ chối kết nối. Báo quản trị viên kiểm tra token BGG.',
  UNAVAILABLE: 'BGG đang không phản hồi. Thử lại sau.',
};

async function upsertPlays(
  tx: Tx,
  userId: string,
  source: PlayImportSource,
  plays: ImportedPlay[],
): Promise<void> {
  const unique = [...new Map(plays.map((play) => [play.sourcePlayId, play])).values()];
  for (let start = 0; start < unique.length; start += INSERT_CHUNK) {
    await tx
      .insert(importedPlays)
      .values(
        unique.slice(start, start + INSERT_CHUNK).map((play) => ({
          ...play,
          userId,
          source,
          playedAt: new Date(play.playedAt),
        })),
      )
      .onConflictDoUpdate({
        target: [importedPlays.userId, importedPlays.source, importedPlays.sourcePlayId],
        set: {
          bggPlayId: sql`excluded.bgg_play_id`,
          gameName: sql`excluded.game_name`,
          gameBggId: sql`excluded.game_bgg_id`,
          releaseYear: sql`excluded.release_year`,
          playedAt: sql`excluded.played_at`,
          durationMinutes: sql`excluded.duration_minutes`,
          quantity: sql`excluded.quantity`,
          location: sql`excluded.location`,
          players: sql`excluded.players`,
          updatedAt: new Date(),
        },
      });
  }
}

export async function getImportStatusService(
  user: { id: string; bggUsername?: string | null },
  bggAvailable: boolean,
): Promise<PlayImportStatusDto> {
  const [counts, [sync]] = await Promise.all([
    db
      .select({ source: importedPlays.source, plays: count() })
      .from(importedPlays)
      .where(eq(importedPlays.userId, user.id))
      .groupBy(importedPlays.source),
    db.select().from(bggPlaySyncs).where(eq(bggPlaySyncs.userId, user.id)),
  ]);
  const playsFrom = (source: PlayImportSource) =>
    counts.find((row) => row.source === source)?.plays ?? 0;
  const stale = sync?.status === 'running' && Date.now() - sync.startedAt.getTime() > STALE_RUN_MS;
  return {
    bgstats: { plays: playsFrom('bgstats') },
    bgg: {
      available: bggAvailable,
      username: user.bggUsername ?? null,
      plays: playsFrom('bgg'),
      status: stale ? 'failed' : (sync?.status ?? 'idle'),
      lastSyncedAt: sync?.lastSyncedAt?.toISOString() ?? null,
      error: stale ? SYNC_ERRORS.UNAVAILABLE : (sync?.error ?? null),
    },
  };
}

export async function importBgStatsService(userId: string, plays: ImportedPlay[]): Promise<void> {
  await db.transaction((tx) => upsertPlays(tx, userId, 'bgstats', plays));
}

export async function deleteImportedPlaysService(
  userId: string,
  source: PlayImportSource,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (source === 'bgg') {
      const [sync] = await tx
        .select({ status: bggPlaySyncs.status, startedAt: bggPlaySyncs.startedAt })
        .from(bggPlaySyncs)
        .where(eq(bggPlaySyncs.userId, userId))
        .for('update');
      if (sync?.status === 'running' && Date.now() - sync.startedAt.getTime() <= STALE_RUN_MS)
        throw new ApiError('CONFLICT', 409, 'Đang đồng bộ BGG, đợi xong rồi xóa.');
      await tx.delete(bggPlaySyncs).where(eq(bggPlaySyncs.userId, userId));
    }
    await tx
      .delete(importedPlays)
      .where(and(eq(importedPlays.userId, userId), eq(importedPlays.source, source)));
  });
}

async function fetchAllPlays(
  source: BggPlaysSource,
  username: string,
  minDate: string | undefined,
  pageDelayMs: number,
): Promise<ImportedPlay[]> {
  const plays: ImportedPlay[] = [];
  let received = 0;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await source.fetchPlays(username, page, minDate);
    plays.push(...result.plays);
    received += result.received;
    if (result.received === 0 || received >= result.total) return plays;
    await new Promise((resolve) => setTimeout(resolve, pageDelayMs));
  }
  return plays;
}

async function runBggSync(
  userId: string,
  username: string,
  startedAt: Date,
  resyncFrom: Date | null,
  source: BggPlaysSource,
  pageDelayMs: number,
): Promise<void> {
  const thisRun = and(eq(bggPlaySyncs.userId, userId), eq(bggPlaySyncs.startedAt, startedAt));
  try {
    const plays = await fetchAllPlays(
      source,
      username,
      resyncFrom?.toISOString().slice(0, 10),
      pageDelayMs,
    );
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ userId: bggPlaySyncs.userId })
        .from(bggPlaySyncs)
        .where(thisRun)
        .for('update');
      if (!current) return;
      await tx
        .delete(importedPlays)
        .where(
          and(
            eq(importedPlays.userId, userId),
            eq(importedPlays.source, 'bgg'),
            resyncFrom ? gte(importedPlays.playedAt, resyncFrom) : undefined,
          ),
        );
      await upsertPlays(tx, userId, 'bgg', plays);
      await tx
        .update(bggPlaySyncs)
        .set({ status: 'idle', lastSyncedAt: startedAt, error: null })
        .where(thisRun);
    });
  } catch (error) {
    const code = error instanceof BggError ? error.code : 'UNAVAILABLE';
    logger.warn({ code, err: error }, 'bgg play sync failed');
    await db
      .update(bggPlaySyncs)
      .set({ status: 'failed', error: SYNC_ERRORS[code] })
      .where(thisRun);
  }
}

/** Starts a background sync; null means one is already running. */
export async function startBggSyncService(
  user: { id: string; bggUsername?: string | null },
  source: BggPlaysSource | undefined,
  pageDelayMs = PAGE_DELAY_MS,
): Promise<{ finished: Promise<void> } | null> {
  if (!source) throw new ApiError('BAD_REQUEST', 400, 'Chưa bật đồng bộ BGG.');
  const username = user.bggUsername?.trim();
  if (!username)
    throw new ApiError('VALIDATION_FAILED', 422, 'Thêm username BGG trong trang Tài khoản trước.');

  const startedAt = new Date();
  const [previous] = await db.select().from(bggPlaySyncs).where(eq(bggPlaySyncs.userId, user.id));
  const claimed = await db
    .insert(bggPlaySyncs)
    .values({ userId: user.id, bggUsername: username, status: 'running', startedAt })
    .onConflictDoUpdate({
      target: bggPlaySyncs.userId,
      set: { bggUsername: username, status: 'running', startedAt, error: null },
      setWhere: or(
        ne(bggPlaySyncs.status, 'running'),
        lt(bggPlaySyncs.startedAt, new Date(startedAt.getTime() - STALE_RUN_MS)),
      ),
    })
    .returning();
  if (claimed.length === 0) return null;

  const sameAccount = previous?.bggUsername.toLowerCase() === username.toLowerCase();
  const resyncFrom =
    sameAccount && previous?.lastSyncedAt
      ? new Date(
          `${new Date(previous.lastSyncedAt.getTime() - RESYNC_WINDOW_DAYS * DAY_MS)
            .toISOString()
            .slice(0, 10)}T00:00:00Z`,
        )
      : null;
  return {
    finished: runBggSync(user.id, username, startedAt, resyncFrom, source, pageDelayMs),
  };
}

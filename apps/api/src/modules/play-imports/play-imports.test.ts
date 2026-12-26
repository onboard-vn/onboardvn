import type { ImportedPlay, PlayImportStatusDto, PlayStatsDto } from '@onboard/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { db } from '../../db/client.js';
import { importedPlays, users } from '../../db/schema/index.js';
import { fakeAuth, fakeUser } from '../../test/fake-auth.js';
import { send } from '../../test/play-world.js';
import { BggError, type BggPlaysPage, type BggPlaysSource } from './bgg-client.js';
import { startBggSyncService } from './service.js';

const stamp = Date.now();
const makeUser = (name: string, bggUsername: string | null) => ({
  ...fakeUser('user'),
  id: `u-imports-${name}-${stamp}`,
  email: `imports-${name}-${stamp}@example.test`,
  username: `imports_${name}_${stamp}`,
  bggUsername,
});
const me = makeUser('me', `bgg-${stamp}`);
const other = makeUser('other', null);

const play = (id: string, day: string, over: Partial<ImportedPlay> = {}): ImportedPlay => ({
  sourcePlayId: id,
  bggPlayId: null,
  gameName: 'Dominion',
  gameBggId: 990_000_001,
  releaseYear: 2008,
  playedAt: `${day}T12:00:00+07:00`,
  durationMinutes: 30,
  quantity: 1,
  location: 'Nhà',
  players: [{ name: 'Mai', isMe: false, score: '3', winner: false }],
  ...over,
});

class FakeBgg implements BggPlaysSource {
  calls: { page: number; minDate: string | undefined }[] = [];
  constructor(public pages: ImportedPlay[][] | BggError) {}
  async fetchPlays(_user: string, page: number, minDate?: string): Promise<BggPlaysPage> {
    this.calls.push({ page, minDate });
    if (this.pages instanceof BggError) throw this.pages;
    const plays = this.pages[page - 1] ?? [];
    return { plays, received: plays.length, total: this.pages.flat().length };
  }
}

const appFor = (user: typeof me | null, bgg?: BggPlaysSource) =>
  createApp({ auth: fakeAuth(user), rateLimit: false, bgg });
const status = async (user = me, bgg: BggPlaysSource | undefined = new FakeBgg([])) =>
  (await (
    await send(appFor(user, bgg), 'GET', '/api/me/play-imports')
  ).json()) as PlayImportStatusDto;
const stats = async () =>
  (await (await send(appFor(me), 'GET', '/api/me/play-stats?year=2026')).json()) as PlayStatsDto;
const sync = async (bgg: BggPlaysSource, user = me) =>
  (await startBggSyncService(user, bgg, 0))?.finished;

beforeAll(async () => {
  await db.insert(users).values([me, other]);
});
afterAll(async () => {
  await db.delete(users).where(eq(users.id, me.id));
  await db.delete(users).where(eq(users.id, other.id));
});

describe('BG Stats import', () => {
  it('updates instead of duplicating when the same file is imported again', async () => {
    const body = { plays: [play('a', '2026-03-01'), play('b', '2026-03-02')] };
    const app = appFor(me);
    expect((await send(app, 'POST', '/api/me/play-imports/bgstats', body)).status).toBe(200);
    body.plays[0]!.durationMinutes = 90;
    expect((await send(app, 'POST', '/api/me/play-imports/bgstats', body)).status).toBe(200);
    expect((await status()).bgstats.plays).toBe(2);
    expect(await stats()).toMatchObject({ plays: 2, games: 1, minutes: 120, players: 1 });
  });

  it('requires sign-in, valid plays and keeps data private', async () => {
    const path = '/api/me/play-imports/bgstats';
    expect(
      (await send(appFor(null), 'POST', path, { plays: [play('x', '2026-01-01')] })).status,
    ).toBe(401);
    expect((await send(appFor(me), 'POST', path, { plays: [{ sourcePlayId: 'x' }] })).status).toBe(
      422,
    );
    expect((await status(other)).bgstats.plays).toBe(0);
  });
});

describe('BGG sync', () => {
  it('pulls every page and does not count plays already in BG Stats twice', async () => {
    const bgg = new FakeBgg([
      [play('1', '2026-03-01'), play('2', '2026-03-02')],
      [play('3', '2026-03-03')],
    ]);
    await sync(bgg);
    expect(bgg.calls).toEqual([
      { page: 1, minDate: undefined },
      { page: 2, minDate: undefined },
    ]);
    expect((await status()).bgg).toMatchObject({ available: true, plays: 3, status: 'idle' });
    expect((await stats()).plays).toBe(3);
  });

  it('re-checks only recent plays and drops the ones removed on BGG', async () => {
    const recent = new Date().toISOString().slice(0, 10);
    await sync(new FakeBgg([[play('4', recent)]]));
    expect((await status()).bgg.plays).toBe(4);
    const next = new FakeBgg([[]]);
    await sync(next);
    expect(next.calls[0]!.minDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const left = await db
      .select({ id: importedPlays.sourcePlayId })
      .from(importedPlays)
      .where(eq(importedPlays.userId, me.id));
    expect(left.map((row) => row.id)).not.toContain('4');
  });

  it('starts over when the BGG account changes', async () => {
    const bgg = new FakeBgg([[play('9', '2020-01-01')]]);
    await sync(bgg, { ...me, bggUsername: `other-${stamp}` });
    expect(bgg.calls[0]!.minDate).toBeUndefined();
    expect((await status()).bgg.plays).toBe(1);
  });

  it('keeps existing plays and explains the failure', async () => {
    await sync(new FakeBgg(new BggError('USER_NOT_FOUND')));
    expect((await status()).bgg).toMatchObject({
      status: 'failed',
      plays: 1,
      error: 'Không tìm thấy username BGG này.',
    });
  });

  it('answers at once and refuses a second run while one is in progress', async () => {
    let release = () => {};
    const slow: BggPlaysSource = {
      fetchPlays: () =>
        new Promise((resolve) => {
          release = () => resolve({ plays: [], received: 0, total: 0 });
        }),
    };
    const res = await send(appFor(me, slow), 'POST', '/api/me/play-imports/bgg/sync');
    expect(res.status).toBe(202);
    expect(((await res.json()) as PlayImportStatusDto).bgg.status).toBe('running');
    expect(await startBggSyncService(me, slow, 0)).toBeNull();
    expect((await send(appFor(me), 'DELETE', '/api/me/play-imports/bgg')).status).toBe(409);
    release();
    await expect.poll(async () => (await status()).bgg.status).toBe('idle');
  });

  it('needs a server token and a BGG username', async () => {
    const path = '/api/me/play-imports/bgg/sync';
    expect((await send(appFor(me), 'POST', path)).status).toBe(400);
    expect((await send(appFor(other, new FakeBgg([])), 'POST', path)).status).toBe(422);
  });

  it('deletes imported plays per source', async () => {
    expect((await send(appFor(me), 'DELETE', '/api/me/play-imports/bgg')).status).toBe(204);
    expect(await status()).toMatchObject({
      bgstats: { plays: 2 },
      bgg: { plays: 0, lastSyncedAt: null },
    });
    expect((await send(appFor(me), 'DELETE', '/api/me/play-imports/nope')).status).toBe(422);
  });
});

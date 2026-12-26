import { computePlayStats, type PlayRecord, type PlayStatsDto } from '@onboard/shared';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import {
  categories,
  gameCategories,
  games,
  identities,
  meetups,
  meetupTables,
  playPlayers,
  plays,
  importedPlays,
  scoreTemplates,
} from '../../db/schema/index.js';
import { gameKey, mergeImportedPlays, normalizeName } from './merge-imported.js';
import { gameName } from './repo.js';

function groupBy<T, V>(rows: T[], keyOf: (row: T) => string, valueOf: (row: T) => V) {
  const groups = new Map<string, V[]>();
  for (const row of rows) {
    const values = groups.get(keyOf(row));
    if (values) values.push(valueOf(row));
    else groups.set(keyOf(row), [valueOf(row)]);
  }
  return groups;
}

async function loadCategories(gameIds: string[]) {
  if (gameIds.length === 0) return new Map<string, { name: string; nameVi: string | null }[]>();
  const rows = await db
    .select({ gameId: gameCategories.gameId, name: categories.name, nameVi: categories.nameVi })
    .from(gameCategories)
    .innerJoin(categories, eq(categories.id, gameCategories.categoryId))
    .where(
      and(inArray(gameCategories.gameId, [...new Set(gameIds)]), ne(categories.kind, 'mechanic')),
    );
  return groupBy(
    rows,
    (row) => row.gameId,
    ({ name, nameVi }) => ({ name, nameVi }),
  );
}

async function loadImportedPlays(userId: string) {
  const rows = await db
    .select({
      play: importedPlays,
      gameId: games.id,
      gameSlug: games.slug,
      gameName,
      playMinutes: games.playMinutes,
    })
    .from(importedPlays)
    .leftJoin(games, eq(games.bggId, importedPlays.gameBggId))
    .where(eq(importedPlays.userId, userId));
  const gameTypes = await loadCategories(rows.flatMap((row) => row.gameId ?? []));

  return rows.map(({ play, ...catalog }) => ({
    source: play.source,
    bggPlayId: play.bggPlayId,
    quantity: play.quantity,
    record: {
      game: {
        key: gameKey(play.gameBggId, play.gameName),
        slug: catalog.gameSlug,
        name: catalog.gameId ? catalog.gameName : play.gameName,
        playMinutes: catalog.playMinutes,
        releaseYear: play.releaseYear,
        categories: gameTypes.get(catalog.gameId ?? '') ?? [],
      },
      startedAt: play.playedAt,
      endedAt: play.durationMinutes
        ? new Date(play.playedAt.getTime() + play.durationMinutes * 60_000)
        : null,
      opponents: play.players
        .filter((player) => !player.isMe)
        .map((player) => ({ key: `name:${normalizeName(player.name)}`, name: player.name })),
      location: play.location ? normalizeName(play.location) : null,
      won: play.players.some((player) => player.isMe && player.winner),
    } satisfies PlayRecord,
  }));
}

async function loadOwnPlays(userId: string): Promise<PlayRecord[]> {
  const rows = await db
    .select({
      id: plays.id,
      startedAt: plays.startedAt,
      endedAt: plays.endedAt,
      identityId: playPlayers.identityId,
      computed: playPlayers.computed,
      gameId: games.id,
      gameSlug: games.slug,
      gameBggId: games.bggId,
      gameName,
      playMinutes: games.playMinutes,
      releaseYear: sql<number | null>`(${scoreTemplates.definition}->>'year')::int`,
      cafeId: meetups.cafeId,
      addressLine: meetups.addressLine,
    })
    .from(plays)
    .innerJoin(playPlayers, eq(playPlayers.playId, plays.id))
    .innerJoin(identities, eq(identities.id, playPlayers.identityId))
    .innerJoin(games, eq(games.id, plays.gameId))
    .leftJoin(scoreTemplates, eq(scoreTemplates.id, plays.scoreTemplateId))
    .leftJoin(meetupTables, eq(meetupTables.id, plays.meetupTableId))
    .leftJoin(meetups, eq(meetups.id, meetupTables.meetupId))
    .where(and(eq(plays.status, 'final'), eq(identities.userId, userId)));
  if (rows.length === 0) return [];

  const [opponentRows, gameTypes] = await Promise.all([
    db
      .select({
        playId: playPlayers.playId,
        key: identities.id,
        name: identities.displayName,
      })
      .from(playPlayers)
      .innerJoin(identities, eq(identities.id, playPlayers.identityId))
      .where(
        and(
          inArray(
            playPlayers.playId,
            rows.map((row) => row.id),
          ),
          sql`${identities.userId} is distinct from ${userId}`,
        ),
      ),
    loadCategories(rows.map((row) => row.gameId)),
  ]);
  const opponents = groupBy(
    opponentRows,
    (row) => row.playId,
    ({ key, name }) => ({ key, name }),
  );

  return rows.map((row) => ({
    game: {
      key: gameKey(row.gameBggId, row.gameName),
      slug: row.gameSlug,
      name: row.gameName,
      playMinutes: row.playMinutes,
      releaseYear: row.releaseYear,
      categories: gameTypes.get(row.gameId) ?? [],
    },
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    opponents: opponents.get(row.id) ?? [],
    location: row.cafeId ?? row.addressLine,
    won: row.computed?.isWinner ?? false,
  }));
}

export async function getPlayStatsService(
  userId: string,
  year: number | null,
): Promise<PlayStatsDto> {
  const [own, imported] = await Promise.all([loadOwnPlays(userId), loadImportedPlays(userId)]);
  return computePlayStats(mergeImportedPlays(own, imported), year);
}

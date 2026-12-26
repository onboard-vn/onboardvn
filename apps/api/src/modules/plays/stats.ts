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
  scoreTemplates,
} from '../../db/schema/index.js';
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

async function loadPlayRecords(userId: string): Promise<PlayRecord[]> {
  const rows = await db
    .select({
      id: plays.id,
      startedAt: plays.startedAt,
      endedAt: plays.endedAt,
      identityId: playPlayers.identityId,
      computed: playPlayers.computed,
      gameId: games.id,
      gameSlug: games.slug,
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

  const [opponentRows, categoryRows] = await Promise.all([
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
    db
      .select({
        gameId: gameCategories.gameId,
        name: categories.name,
        nameVi: categories.nameVi,
      })
      .from(gameCategories)
      .innerJoin(categories, eq(categories.id, gameCategories.categoryId))
      .where(
        and(
          inArray(gameCategories.gameId, [...new Set(rows.map((row) => row.gameId))]),
          ne(categories.kind, 'mechanic'),
        ),
      ),
  ]);
  const opponents = groupBy(
    opponentRows,
    (row) => row.playId,
    ({ key, name }) => ({ key, name }),
  );
  const gameTypes = groupBy(
    categoryRows,
    (row) => row.gameId,
    ({ name, nameVi }) => ({ name, nameVi }),
  );

  return rows.map((row) => ({
    game: {
      key: row.gameId,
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
  return computePlayStats(await loadPlayRecords(userId), year);
}

import { z } from 'zod';

const MAX_TRACKED_MINUTES = 12 * 60;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

export const playStatsQuerySchema = z.object({
  year: z.coerce.number().int().min(1970).max(2100).optional(),
});

export interface PlayRecord {
  game: {
    key: string;
    slug: string | null;
    name: string;
    playMinutes: number | null;
    releaseYear: number | null;
    categories: { name: string; nameVi: string | null }[];
  };
  startedAt: Date;
  endedAt: Date | null;
  /** Everyone at the table except the owner of these stats. */
  opponents: { key: string; name: string }[];
  location: string | null;
  won: boolean;
}

export interface PlayStatsGame {
  slug: string | null;
  name: string;
  plays: number;
  minutes: number;
}

export interface PlayStatsDto {
  year: number | null;
  years: number[];
  plays: number;
  wins: number;
  games: number;
  newGames: number;
  minutes: number;
  /** Plays without a usable duration, counted with the game's listed play time. */
  estimatedPlays: number;
  hIndex: number;
  players: number;
  locations: number;
  days: number;
  months: number[];
  topGames: PlayStatsGame[];
  topPlayers: { name: string; plays: number }[];
  categories: { name: string; nameVi: string | null; plays: number }[];
  releaseYears: { year: number; plays: number }[];
}

const vietnamDate = (date: Date) =>
  new Date(date.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);

const vietnamYear = (record: PlayRecord) => Number(vietnamDate(record.startedAt).slice(0, 4));

function durationOf(record: PlayRecord): { minutes: number; estimated: boolean } {
  const minutes = record.endedAt
    ? Math.round((record.endedAt.getTime() - record.startedAt.getTime()) / 60_000)
    : 0;
  return minutes >= 1 && minutes <= MAX_TRACKED_MINUTES
    ? { minutes, estimated: false }
    : { minutes: record.game.playMinutes ?? 0, estimated: true };
}

/** Largest h such that h games were played at least h times each. */
export function hIndexOf(playCounts: number[]): number {
  const sorted = [...playCounts].sort((a, b) => b - a);
  const firstBelow = sorted.findIndex((count, index) => count < index + 1);
  return firstBelow === -1 ? sorted.length : firstBelow;
}

function tally<T>(items: T[], keyOf: (item: T) => string): { item: T; plays: number }[] {
  const counts = new Map<string, { item: T; plays: number }>();
  for (const item of items) {
    const entry = counts.get(keyOf(item));
    if (entry) entry.plays += 1;
    else counts.set(keyOf(item), { item, plays: 1 });
  }
  return [...counts.values()].sort((a, b) => b.plays - a.plays);
}

export function computePlayStats(all: PlayRecord[], year: number | null): PlayStatsDto {
  const records = year === null ? all : all.filter((record) => vietnamYear(record) === year);

  const firstYearByGame = new Map<string, number>();
  for (const record of all) {
    const played = vietnamYear(record);
    const known = firstYearByGame.get(record.game.key);
    if (known === undefined || played < known) firstYearByGame.set(record.game.key, played);
  }

  const games = new Map<string, PlayStatsGame>();
  const months = Array.from({ length: 12 }, () => 0);
  let minutes = 0;
  let estimatedPlays = 0;
  for (const record of records) {
    const duration = durationOf(record);
    minutes += duration.minutes;
    if (duration.estimated) estimatedPlays += 1;
    months[Number(vietnamDate(record.startedAt).slice(5, 7)) - 1]! += 1;

    const game = games.get(record.game.key) ?? {
      slug: record.game.slug,
      name: record.game.name,
      plays: 0,
      minutes: 0,
    };
    game.plays += 1;
    game.minutes += duration.minutes;
    games.set(record.game.key, game);
  }

  const players = tally(
    records.flatMap((record) => record.opponents),
    (player) => player.key,
  );

  return {
    year,
    years: [...new Set(all.map(vietnamYear))].sort((a, b) => b - a),
    plays: records.length,
    wins: records.filter((record) => record.won).length,
    games: games.size,
    newGames:
      year === null
        ? games.size
        : [...games.keys()].filter((key) => firstYearByGame.get(key) === year).length,
    minutes,
    estimatedPlays,
    hIndex: hIndexOf([...games.values()].map((game) => game.plays)),
    players: players.length,
    locations: new Set(records.flatMap((record) => record.location ?? [])).size,
    days: new Set(records.map((record) => vietnamDate(record.startedAt))).size,
    months,
    topGames: [...games.values()]
      .sort((a, b) => b.minutes - a.minutes || b.plays - a.plays || a.name.localeCompare(b.name))
      .slice(0, 10),
    topPlayers: players.slice(0, 5).map(({ item, plays }) => ({ name: item.name, plays })),
    categories: tally(
      records.flatMap((record) => record.game.categories),
      (category) => category.name,
    )
      .slice(0, 8)
      .map(({ item, plays }) => ({ ...item, plays })),
    releaseYears: tally(
      records.flatMap((record) => record.game.releaseYear ?? []),
      String,
    )
      .slice(0, 6)
      .map(({ item, plays }) => ({ year: item, plays })),
  };
}

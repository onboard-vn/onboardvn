import { describe, expect, it } from 'vitest';
import { computePlayStats, hIndexOf, type PlayRecord } from './play-stats.js';

const record = (
  key: string,
  startedAt: string,
  minutes: number | null,
  over: Partial<PlayRecord> = {},
): PlayRecord => {
  const start = new Date(startedAt);
  return {
    game: { key, slug: key, name: key, playMinutes: 45, releaseYear: 2020, categories: [] },
    startedAt: start,
    endedAt: minutes === null ? null : new Date(start.getTime() + minutes * 60_000),
    opponents: [],
    location: null,
    won: false,
    ...over,
  };
};

describe('hIndexOf', () => {
  it('needs h games with at least h plays each', () => {
    expect(hIndexOf([])).toBe(0);
    expect(hIndexOf([9])).toBe(1);
    expect(hIndexOf([5, 4, 3, 2, 1])).toBe(3);
    expect(hIndexOf([3, 3, 3])).toBe(3);
  });
});

describe('computePlayStats', () => {
  it('assigns a play to its Vietnam calendar year and month', () => {
    const plays = [
      record('a', '2025-12-31T18:00:00Z', 30),
      record('b', '2025-12-31T16:00:00Z', 30),
    ];
    expect(computePlayStats(plays, 2026)).toMatchObject({ plays: 1, years: [2026, 2025] });
    expect(computePlayStats(plays, 2026).months[0]).toBe(1);
    expect(computePlayStats(plays, 2025).months[11]).toBe(1);
  });

  it('counts a game as new only in the first year it was played', () => {
    const plays = [
      record('old', '2025-05-01T10:00:00Z', 30),
      record('old', '2026-05-01T10:00:00Z', 30),
      record('new', '2026-05-02T10:00:00Z', 30),
    ];
    expect(computePlayStats(plays, 2026)).toMatchObject({ games: 2, newGames: 1, days: 2 });
  });

  it('replaces missing or implausible durations with the listed play time', () => {
    const stats = computePlayStats(
      [
        record('a', '2026-05-01T10:00:00Z', 60),
        record('a', '2026-05-02T10:00:00Z', null),
        record('a', '2026-05-03T10:00:00Z', 60 * 50),
      ],
      2026,
    );
    expect(stats).toMatchObject({ minutes: 60 + 45 + 45, estimatedPlays: 2 });
  });

  it('counts distinct people and places and ranks games by time', () => {
    const mai = { key: 'm', name: 'Mai' };
    const an = { key: 'n', name: 'An' };
    const stats = computePlayStats(
      [
        record('short', '2026-05-01T10:00:00Z', 10, { opponents: [mai, an], location: 'x' }),
        record('short', '2026-05-01T11:00:00Z', 10, { opponents: [mai], location: 'x', won: true }),
        record('long', '2026-05-02T10:00:00Z', 180),
      ],
      2026,
    );
    expect(stats).toMatchObject({ players: 2, locations: 1, wins: 1, hIndex: 1 });
    expect(stats.topGames.map((game) => game.name)).toEqual(['long', 'short']);
    expect(stats.topPlayers[0]).toEqual({ name: 'Mai', plays: 2 });
  });

  it('returns zeros for a year without plays', () => {
    expect(computePlayStats([], 2026)).toMatchObject({ plays: 0, hIndex: 0, topGames: [] });
  });
});

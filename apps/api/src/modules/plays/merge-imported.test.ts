import type { PlayRecord } from '@onboard/shared';
import { describe, expect, it } from 'vitest';
import { gameKey, mergeImportedPlays, type ImportedPlayRecord } from './merge-imported.js';

const record = (day: string, bggId = 1, opponent?: { key: string; name: string }): PlayRecord => ({
  game: {
    key: gameKey(bggId, 'x'),
    slug: null,
    name: 'x',
    playMinutes: null,
    releaseYear: null,
    categories: [],
  },
  startedAt: new Date(`${day}T12:00:00+07:00`),
  endedAt: null,
  opponents: opponent ? [opponent] : [],
  location: null,
  won: false,
});
const imported = (
  source: 'bgstats' | 'bgg',
  day: string,
  over: Partial<ImportedPlayRecord> = {},
): ImportedPlayRecord => ({ source, bggPlayId: null, quantity: 1, record: record(day), ...over });

describe('mergeImportedPlays', () => {
  it('counts a play logged in all three places once', () => {
    const merged = mergeImportedPlays(
      [record('2026-03-01')],
      [imported('bgstats', '2026-03-01'), imported('bgg', '2026-03-01')],
    );
    expect(merged).toHaveLength(1);
  });

  it('keeps the extra plays a source has on the same day', () => {
    expect(
      mergeImportedPlays([record('2026-03-01')], [imported('bgg', '2026-03-01', { quantity: 3 })]),
    ).toHaveLength(3);
  });

  it('matches linked BGG plays even when the dates differ', () => {
    const merged = mergeImportedPlays(
      [],
      [
        imported('bgstats', '2026-03-01', { bggPlayId: 9 }),
        imported('bgg', '2026-03-02', { bggPlayId: 9 }),
        imported('bgg', '2026-03-02', { bggPlayId: 10 }),
      ],
    );
    expect(merged).toHaveLength(2);
  });

  it('does not merge different games or days', () => {
    expect(
      mergeImportedPlays(
        [record('2026-03-01')],
        [
          imported('bgg', '2026-03-02'),
          imported('bgg', '2026-03-01', { record: record('2026-03-01', 2) }),
        ],
      ),
    ).toHaveLength(3);
  });

  it('recognizes an opponent by name only when the name is unambiguous', () => {
    const mai = { key: 'name:mai', name: 'Mai' };
    const keyOf = (own: PlayRecord[]) =>
      mergeImportedPlays(own, [
        imported('bgg', '2026-03-05', { record: record('2026-03-05', 1, mai) }),
      ]).at(-1)!.opponents[0]!.key;
    const one = record('2026-03-01', 1, { key: 'id-1', name: 'mai ' });
    expect(keyOf([one])).toBe('id-1');
    expect(keyOf([one, record('2026-03-02', 1, { key: 'id-2', name: 'Mai' })])).toBe('name:mai');
  });
});

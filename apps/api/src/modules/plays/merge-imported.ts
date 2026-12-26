import type { PlayImportSource, PlayRecord } from '@onboard/shared';

export interface ImportedPlayRecord {
  source: PlayImportSource;
  bggPlayId: number | null;
  quantity: number;
  record: PlayRecord;
}

export const normalizeName = (name: string) =>
  name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

export const gameKey = (bggId: number | null, name: string) =>
  bggId ? `bgg:${bggId}` : `name:${normalizeName(name)}`;

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const sessionKey = (record: PlayRecord) =>
  `${new Date(record.startedAt.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10)}|${record.game.key}`;

/** Gives an imported player the key of the only OnBoardVN opponent with the same name. */
function linkOpponents(own: PlayRecord[], imported: ImportedPlayRecord[]): ImportedPlayRecord[] {
  const keysByName = new Map<string, Set<string>>();
  for (const { key, name } of own.flatMap((record) => record.opponents)) {
    const keys = keysByName.get(normalizeName(name)) ?? new Set();
    keysByName.set(normalizeName(name), keys.add(key));
  }
  return imported.map((play) => ({
    ...play,
    record: {
      ...play.record,
      opponents: play.record.opponents.map((opponent) => {
        const keys = [...(keysByName.get(normalizeName(opponent.name)) ?? [])];
        return keys.length === 1 ? { ...opponent, key: keys[0]! } : opponent;
      }),
    },
  }));
}

/**
 * The same play can be logged in OnBoardVN, BG Stats and BGG. For each game and day a source only
 * adds the plays it has beyond the ones already counted; linked BGG play ids always match.
 */
export function mergeImportedPlays(
  own: PlayRecord[],
  imported: ImportedPlayRecord[],
): PlayRecord[] {
  const linked = linkOpponents(own, imported);
  const merged = [...own];
  const knownBggPlays = new Set<number>();

  for (const source of ['bgstats', 'bgg'] as const) {
    const counted = new Map<string, number>();
    for (const record of merged)
      counted.set(sessionKey(record), (counted.get(sessionKey(record)) ?? 0) + 1);

    const isKnown = (play: ImportedPlayRecord) =>
      play.bggPlayId !== null && knownBggPlays.has(play.bggPlayId);
    const plays = linked
      .filter((play) => play.source === source)
      .sort((a, b) => Number(isKnown(b)) - Number(isKnown(a)));

    for (const play of plays) {
      const known = isKnown(play);
      for (let copy = 0; copy < play.quantity; copy += 1) {
        const remaining = counted.get(sessionKey(play.record)) ?? 0;
        if (remaining > 0) counted.set(sessionKey(play.record), remaining - 1);
        else if (!known) merged.push(play.record);
      }
    }
    for (const play of plays) if (play.bggPlayId !== null) knownBggPlays.add(play.bggPlayId);
  }
  return merged;
}

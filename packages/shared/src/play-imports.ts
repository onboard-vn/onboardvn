import { z } from 'zod';

export const PLAY_IMPORT_CHUNK = 500;

export const playImportSourceEnum = z.enum(['bgstats', 'bgg']);
export type PlayImportSource = z.infer<typeof playImportSourceEnum>;

export const importedPlayerSchema = z.object({
  name: z.string().trim().min(1).max(200),
  isMe: z.boolean(),
  score: z.string().max(100).nullable(),
  winner: z.boolean(),
});
export type ImportedPlayer = z.infer<typeof importedPlayerSchema>;

export const importedPlaySchema = z.object({
  sourcePlayId: z.string().min(1).max(100),
  /** Set when the source knows which BGG play this one was posted as. */
  bggPlayId: z.number().int().positive().nullable(),
  gameName: z.string().trim().min(1).max(300),
  gameBggId: z.number().int().positive().nullable(),
  releaseYear: z.number().int().min(-5000).max(2200).nullable(),
  playedAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().positive().max(100_000).nullable(),
  quantity: z.number().int().min(1).max(1000),
  location: z.string().trim().min(1).max(300).nullable(),
  players: z.array(importedPlayerSchema).max(100),
});
export type ImportedPlay = z.infer<typeof importedPlaySchema>;

export const bgStatsImportSchema = z.object({
  plays: z.array(importedPlaySchema).min(1).max(PLAY_IMPORT_CHUNK),
});

export const playImportSourceParamSchema = z.object({ source: playImportSourceEnum });

export interface PlayImportStatusDto {
  bgstats: { plays: number };
  bgg: {
    /** False when the server has no BGG token. */
    available: boolean;
    username: string | null;
    plays: number;
    status: 'idle' | 'running' | 'failed';
    lastSyncedAt: string | null;
    error: string | null;
  };
}

const refId = z.number().int();
const optionalText = z.string().nullish();
const bgStatsFileSchema = z.object({
  userInfo: z.object({ meRefId: refId.nullish() }).nullish(),
  games: z.array(
    z.object({
      id: refId,
      name: z.string(),
      bggId: z.number().nullish(),
      bggYear: z.number().nullish(),
    }),
  ),
  players: z.array(z.object({ id: refId, name: z.string() })),
  locations: z.array(z.object({ id: refId, name: z.string() })).nullish(),
  plays: z.array(
    z.object({
      uuid: z.string(),
      ignored: z.boolean().nullish(),
      playDate: z.string(),
      durationMin: z.number().nullish(),
      bggId: z.number().nullish(),
      gameRefId: refId,
      locationRefId: refId.nullish(),
      playerScores: z
        .array(
          z.object({
            playerRefId: refId,
            score: z.union([z.string(), z.number()]).nullish(),
            winner: z.boolean().nullish(),
          }),
        )
        .nullish(),
    }),
  ),
});

const positive = (value: number | null | undefined) =>
  value && value > 0 ? Math.round(value) : null;
const textOrNull = (value: z.infer<typeof optionalText>) => value?.trim() || null;

/** BG Stats writes local device time without an offset, so it is read as Vietnam time. */
function bgStatsDate(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(value);
  const date = match ? new Date(`${match[1]}T${match[2]}+07:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

export interface BgStatsParseResult {
  plays: ImportedPlay[];
  skipped: number;
}

/** Returns null when the file is not a BG Stats export. */
export function parseBgStatsExport(raw: unknown): BgStatsParseResult | null {
  const file = bgStatsFileSchema.safeParse(raw);
  if (!file.success) return null;
  const { games, players, locations, plays, userInfo } = file.data;
  const gameById = new Map(games.map((game) => [game.id, game]));
  const playerById = new Map(players.map((player) => [player.id, player.name]));
  const locationById = new Map((locations ?? []).map((location) => [location.id, location.name]));
  const me = userInfo?.meRefId ?? null;

  const parsed = plays.flatMap((play) => {
    const game = gameById.get(play.gameRefId);
    const playedAt = bgStatsDate(play.playDate);
    const scores = play.playerScores ?? [];
    const tookPart = me === null || scores.some((score) => score.playerRefId === me);
    if (play.ignored || !game || !playedAt || !tookPart) return [];
    const result = importedPlaySchema.safeParse({
      sourcePlayId: play.uuid,
      bggPlayId: positive(play.bggId),
      gameName: game.name,
      gameBggId: positive(game.bggId),
      releaseYear: game.bggYear || null,
      playedAt,
      durationMinutes: positive(play.durationMin),
      quantity: 1,
      location: textOrNull(locationById.get(play.locationRefId ?? -1)),
      players: scores.flatMap((score) => {
        const name = textOrNull(playerById.get(score.playerRefId));
        if (!name) return [];
        return {
          name,
          isMe: score.playerRefId === me,
          score: textOrNull(score.score?.toString()),
          winner: score.winner ?? false,
        };
      }),
    });
    return result.success ? [result.data] : [];
  });
  return { plays: parsed, skipped: plays.length - parsed.length };
}

export interface BgStatsPushPlay {
  id: string;
  game: { id: string; name: string; bggId: number | null };
  startedAt: string;
  endedAt: string | null;
  lowestWins: boolean;
  noPoints: boolean;
  players: {
    id: string;
    name: string;
    score: number | null;
    rank: number | null;
    winner: boolean;
    role: string | null;
    team: string | null;
  }[];
}

/** Link documented by BG Stats for creating a play from another app. */
export function bgStatsPlayUrl(play: BgStatsPushPlay): string {
  const minutes = play.endedAt
    ? Math.round((Date.parse(play.endedAt) - Date.parse(play.startedAt)) / 60_000)
    : 0;
  const data = {
    sourceName: 'OnBoardVN',
    sourcePlayId: play.id,
    playDate: new Date(play.startedAt).toISOString().slice(0, 19).replace('T', ' '),
    ...(minutes >= 1 && minutes <= 12 * 60 ? { durationMin: minutes } : {}),
    game: {
      name: play.game.name,
      sourceGameId: play.game.id,
      ...(play.game.bggId ? { bggId: play.game.bggId } : {}),
      highestWins: !play.lowestWins,
      noPoints: play.noPoints,
    },
    players: play.players.map((player) => ({
      name: player.name,
      sourcePlayerId: player.id,
      winner: player.winner,
      ...(player.score !== null && !play.noPoints ? { score: String(player.score) } : {}),
      ...(player.rank !== null ? { rank: player.rank } : {}),
      ...(player.role ? { role: player.role } : {}),
      ...(player.team ? { team: player.team } : {}),
    })),
  };
  return `https://app.bgstatsapp.com/createPlay.html?data=${encodeURIComponent(JSON.stringify(data))}`;
}

import { describe, expect, it } from 'vitest';
import { bgStatsPlayUrl, parseBgStatsExport } from './play-imports.js';

const file = () => ({
  userInfo: { meRefId: 2 },
  challenges: [],
  games: [{ id: 1, name: 'Dominion', bggId: 36218, bggYear: 2008, noPoints: false }],
  players: [
    { id: 2, name: 'Tôi' },
    { id: 3, name: 'Mai' },
  ],
  locations: [{ id: 1, name: 'Nhà' }],
  plays: [
    {
      uuid: 'play-1',
      ignored: false,
      playDate: '2026-03-01 00:30:00',
      durationMin: 53,
      bggId: 77,
      gameRefId: 1,
      locationRefId: 1,
      playerScores: [
        { playerRefId: 2, score: '34', winner: true },
        { playerRefId: 3, score: '', winner: false },
      ],
    },
  ],
});

describe('parseBgStatsExport', () => {
  it('resolves games, players and places and reads the date as Vietnam time', () => {
    expect(parseBgStatsExport(file())).toEqual({
      skipped: 0,
      plays: [
        {
          sourcePlayId: 'play-1',
          bggPlayId: 77,
          gameName: 'Dominion',
          gameBggId: 36218,
          releaseYear: 2008,
          playedAt: '2026-02-28T17:30:00.000Z',
          durationMinutes: 53,
          quantity: 1,
          location: 'Nhà',
          players: [
            { name: 'Tôi', isMe: true, score: '34', winner: true },
            { name: 'Mai', isMe: false, score: null, winner: false },
          ],
        },
      ],
    });
  });

  it('treats zero placeholders as missing and skips plays without me', () => {
    const data = file();
    data.plays[0]!.bggId = 0;
    data.plays[0]!.durationMin = 0;
    data.plays.push({
      ...data.plays[0]!,
      uuid: 'play-2',
      playerScores: [data.plays[0]!.playerScores[1]!],
    });
    const result = parseBgStatsExport(data)!;
    expect(result.skipped).toBe(1);
    expect(result.plays[0]).toMatchObject({ bggPlayId: null, durationMinutes: null });
  });

  it('rejects other JSON files', () => {
    expect(parseBgStatsExport({ hello: 1 })).toBeNull();
    expect(parseBgStatsExport(null)).toBeNull();
  });
});

describe('bgStatsPlayUrl', () => {
  const play = {
    id: 'p1',
    game: { id: 'g1', name: 'Cá & Mèo', bggId: null },
    startedAt: '2026-03-01T10:00:00.000Z',
    endedAt: '2026-03-01T11:30:00.000Z',
    lowestWins: false,
    noPoints: false,
    players: [{ id: 'a', name: 'Mai', score: 12, rank: 1, winner: true, role: null, team: null }],
  };
  const decode = (url: string) => JSON.parse(new URL(url).searchParams.get('data')!) as unknown;

  it('encodes a finished play in the documented format', () => {
    expect(decode(bgStatsPlayUrl(play))).toEqual({
      sourceName: 'OnBoardVN',
      sourcePlayId: 'p1',
      playDate: '2026-03-01 10:00:00',
      durationMin: 90,
      game: { name: 'Cá & Mèo', sourceGameId: 'g1', highestWins: true, noPoints: false },
      players: [{ name: 'Mai', sourcePlayerId: 'a', winner: true, score: '12', rank: 1 }],
    });
  });

  it('omits scores for games without points', () => {
    expect(decode(bgStatsPlayUrl({ ...play, noPoints: true }))).toMatchObject({
      game: { noPoints: true },
      players: [{ name: 'Mai', sourcePlayerId: 'a', winner: true, rank: 1 }],
    });
  });
});

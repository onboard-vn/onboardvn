import { afterEach, describe, expect, it, vi } from 'vitest';
import { BggClient, parsePlaysXml } from './bgg-client.js';

const XML = `<?xml version="1.0" encoding="utf-8"?>
<plays username="Long" userid="1" total="3" page="1" termsofuse="https://boardgamegeek.com/xmlapi/termsofuse">
  <play id="101" date="2026-03-01" quantity="2" length="60" incomplete="0" nowinstats="0" location="Nhà">
    <item name="Ca&#039;tan &amp; Co" objecttype="thing" objectid="13"><subtypes><subtype value="boardgame"/></subtypes></item>
    <comments>ok</comments>
    <players>
      <player username="long" userid="1" name="L" startposition="1" color="" score="10" new="0" rating="0" win="1"/>
      <player username="" userid="0" name="Mai" startposition="2" color="" score="" new="0" rating="0" win="0"/>
    </players>
  </play>
  <play id="102" date="2026-03-02" quantity="1" length="0" incomplete="0" nowinstats="0" location="">
    <item name="Azul" objecttype="thing" objectid="230802"/>
  </play>
  <play id="103" date="2026-03-03" quantity="1" length="0" incomplete="1" nowinstats="0" location="">
    <item name="Azul" objecttype="thing" objectid="230802"/>
  </play>
</plays>`;

afterEach(() => vi.unstubAllGlobals());

describe('parsePlaysXml', () => {
  it('maps plays, splits time across quantity and drops unfinished plays', () => {
    const page = parsePlaysXml(XML, 'LONG');
    expect(page).toMatchObject({ received: 3, total: 3 });
    expect(page.plays).toEqual([
      {
        sourcePlayId: '101',
        bggPlayId: 101,
        gameName: "Ca'tan & Co",
        gameBggId: 13,
        releaseYear: null,
        playedAt: '2026-03-01T12:00:00+07:00',
        durationMinutes: 30,
        quantity: 2,
        location: 'Nhà',
        players: [
          { name: 'L', isMe: true, score: '10', winner: true },
          { name: 'Mai', isMe: false, score: null, winner: false },
        ],
      },
      expect.objectContaining({ sourcePlayId: '102', durationMinutes: null, players: [] }),
    ]);
  });

  it('accepts an empty history', () => {
    expect(parsePlaysXml('<plays username="a" total="0" page="1"/>', 'a')).toEqual({
      plays: [],
      received: 0,
      total: 0,
    });
  });

  it('tells an unknown user from an unexpected answer', () => {
    expect(() =>
      parsePlaysXml("<div class='messagebox error'>Invalid object or user</div>", 'a'),
    ).toThrow('USER_NOT_FOUND');
    expect(() => parsePlaysXml('<html><body>Hi</body></html>', 'a')).toThrow('UNAVAILABLE');
  });
});

describe('BggClient', () => {
  it('sends the token, retries queued answers and passes filters', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 202 }))
      .mockResolvedValueOnce(new Response(XML));
    vi.stubGlobal('fetch', fetchMock);
    const page = await new BggClient('token', 0).fetchPlays('Long N', 2, '2026-01-01');
    expect(page.received).toBe(3);
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe(
      'https://boardgamegeek.com/xmlapi2/plays?username=Long+N&page=2&mindate=2026-01-01',
    );
    expect(init?.headers).toEqual({ authorization: 'Bearer token' });
  });

  it('does not retry a rejected token', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(new BggClient('bad', 0).fetchPlays('a', 1)).rejects.toThrow('UNAUTHORIZED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

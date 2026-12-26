import type { MidpointDto, MyAreaDto } from '@onboard/shared';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '../../db/client.js';
import {
  cafes,
  meetupCafeVotes,
  meetupOrigins,
  meetupParticipants,
  meetups,
  userAreas,
  wards,
} from '../../db/schema/index.js';
import { createWorld, send, type App, type World } from '../../test/play-world.js';
import { purgeEndedOrigins } from './repo.js';

let w: World;
let host: App;
let seated: App;
let other: App;
let base: string;
const cafeIds: Record<'west' | 'middle' | 'east' | 'hidden', string> = {
  west: '',
  middle: '',
  east: '',
  hidden: '',
};
let wardCode: string;

const WEST = { lat: 10, lng: 104 };
const EAST = { lat: 10, lng: 104.2 };

const midpoint = async (app: App) =>
  (await (await send(app, 'GET', `${base}/midpoint`)).json()) as MidpointDto;
const mine = (dto: MidpointDto) =>
  dto.candidates.filter((c) => Object.values(cafeIds).includes(c.cafe.id)).map((c) => c.cafe.id);

beforeAll(async () => {
  w = await createWorld('mid');
  host = w.appFor(w.users.host);
  seated = w.appFor(w.users.seated);
  other = w.appFor(w.users.other);
  base = `/api/events/${w.meetupId}`;
  const provinceCode = `pw-p-${w.stamp}`;
  wardCode = `mid-w-${w.stamp}`;
  await db
    .insert(wards)
    .values({ code: wardCode, provinceCode, name: 'Phường Giữa', slug: wardCode });
  for (const [key, lng] of [
    ['west', 104],
    ['middle', 104.1],
    ['east', 104.2],
    ['hidden', 104.1],
  ] as const) {
    const [cafe] = await db
      .insert(cafes)
      .values({
        slug: `mid-${key}-${w.stamp}`,
        name: `Quán ${key}`,
        provinceCode,
        wardCode,
        addressLine: '1 Test',
        lat: '10',
        lng: String(lng),
        consentStatus: key === 'hidden' ? 'pending' : 'granted',
      })
      .returning({ id: cafes.id });
    cafeIds[key] = cafe!.id;
  }
});

beforeEach(async () => {
  await db.delete(meetupOrigins).where(eq(meetupOrigins.meetupId, w.meetupId));
  await db.delete(meetupCafeVotes).where(eq(meetupCafeVotes.meetupId, w.meetupId));
  await db.delete(userAreas).where(
    inArray(
      userAreas.userId,
      Object.values(w.users).map((u) => u.id),
    ),
  );
  await db
    .update(meetups)
    .set({ status: 'scheduled', startsAt: new Date(Date.now() + 86_400_000), endsAt: null })
    .where(eq(meetups.id, w.meetupId));
});

afterAll(async () => {
  await db.delete(meetups).where(eq(meetups.id, w.meetupId));
  await db.delete(cafes).where(inArray(cafes.id, Object.values(cafeIds)));
  await db.delete(wards).where(eq(wards.code, wardCode));
  await w.cleanup();
  await pool.end();
});

describe('profile area', () => {
  it('stores only an approximate area and can be removed', async () => {
    const saved = await send(host, 'PUT', '/api/me/area', { lat: 21.028511, lng: 105.804817 });
    expect(await saved.json()).toEqual({ area: { lat: 21.03, lng: 105.8 } });
    const read = await send(host, 'GET', '/api/me/area');
    expect(read.headers.get('cache-control')).toContain('no-store');
    expect(((await read.json()) as MyAreaDto).area).toEqual({ lat: 21.03, lng: 105.8 });
    expect((await send(host, 'DELETE', '/api/me/area')).status).toBe(204);
    expect(await (await send(host, 'GET', '/api/me/area')).json()).toEqual({ area: null });
  });

  it('rejects anonymous users and places outside Vietnam', async () => {
    expect((await send(w.appFor(null), 'GET', '/api/me/area')).status).toBe(401);
    expect((await send(host, 'PUT', '/api/me/area', { lat: 48.8, lng: 2.3 })).status).toBe(422);
  });
});

describe('suggestions', () => {
  it('waits for two located people, then ranks by the longest trip', async () => {
    await send(host, 'PUT', `${base}/midpoint/origin`, WEST);
    expect((await midpoint(host)).candidates).toEqual([]);
    await send(seated, 'PUT', `${base}/midpoint/origin`, EAST);

    const dto = await midpoint(host);
    expect(dto.locatedCount).toBe(2);
    expect(mine(dto)[0]).toBe(cafeIds.middle);
    expect(mine(dto)).not.toContain(cafeIds.hidden);
    const middle = dto.candidates.find((c) => c.cafe.id === cafeIds.middle)!;
    expect(middle).toMatchObject({ farthestKm: 11, averageKm: 11, viewerKm: 11 });
  });

  it('uses own pin first, then profile area, then what the host entered', async () => {
    const seatedId = w.users.seated.id;
    await send(host, 'POST', `${base}/midpoint/origins`, { ...EAST, userId: seatedId });
    expect((await midpoint(seated)).viewer.source).toBe('host');
    await send(seated, 'PUT', '/api/me/area', EAST);
    expect((await midpoint(seated)).viewer.source).toBe('profile');
    await send(seated, 'PUT', `${base}/midpoint/origin`, WEST);
    expect((await midpoint(seated)).viewer).toEqual({ source: 'self', pin: WEST });
    await send(seated, 'DELETE', `${base}/midpoint/origin`);
    expect((await midpoint(seated)).viewer).toEqual({ source: 'profile', pin: null });
  });

  it('never returns the coordinates of other people', async () => {
    await send(host, 'PUT', `${base}/midpoint/origin`, WEST);
    await send(seated, 'PUT', `${base}/midpoint/origin`, { lat: 10.37, lng: 104.29 });
    await send(host, 'POST', `${base}/midpoint/origins`, {
      lat: 10.41,
      lng: 104.33,
      guestName: 'Mai',
    });
    const body = JSON.stringify(await midpoint(host));
    for (const secret of ['10.37', '104.29', '10.41', '104.33']) expect(body).not.toContain(secret);
  });
});

describe('entering a place for others', () => {
  it('lets only the creator add and remove guests', async () => {
    const guest = { ...WEST, guestName: 'Mai' };
    expect((await send(seated, 'POST', `${base}/midpoint/origins`, guest)).status).toBe(403);
    expect((await send(host, 'POST', `${base}/midpoint/origins`, guest)).status).toBe(204);

    const forMember = (await midpoint(seated)).people.find((p) => p.name === 'Mai')!;
    expect(forMember).toMatchObject({ located: true, hostOriginId: null });
    const originId = (await midpoint(host)).people.find((p) => p.name === 'Mai')!.hostOriginId!;
    const path = `${base}/midpoint/origins/${originId}`;
    expect((await send(seated, 'DELETE', path)).status).toBe(403);
    expect((await send(host, 'DELETE', path)).status).toBe(204);
    expect((await midpoint(host)).people.some((p) => p.name === 'Mai')).toBe(false);
  });

  it('rejects someone who has not joined', async () => {
    const res = await send(host, 'POST', `${base}/midpoint/origins`, {
      ...WEST,
      userId: w.users.other.id,
    });
    expect(res.status).toBe(422);
  });
});

describe('votes', () => {
  beforeEach(async () => {
    await send(host, 'PUT', `${base}/midpoint/origin`, WEST);
    await send(seated, 'PUT', `${base}/midpoint/origin`, EAST);
  });

  it('counts one vote per person per café and allows taking it back', async () => {
    const path = `${base}/midpoint/votes/${cafeIds.middle}`;
    await send(host, 'PUT', path);
    await send(host, 'PUT', path);
    await send(seated, 'PUT', path);
    const find = (dto: MidpointDto) => dto.candidates.find((c) => c.cafe.id === cafeIds.middle)!;
    expect(find(await midpoint(host))).toMatchObject({ votes: 2, viewerVoted: true });
    await send(host, 'DELETE', path);
    expect(find(await midpoint(host))).toMatchObject({ votes: 1, viewerVoted: false });
  });

  it('refuses cafés that are not public', async () => {
    const res = await send(host, 'PUT', `${base}/midpoint/votes/${cafeIds.hidden}`);
    expect(res.status).toBe(422);
  });

  it('drops the pin and votes of someone who declines', async () => {
    const [before] = await db
      .select()
      .from(meetupParticipants)
      .where(eq(meetupParticipants.userId, w.users.seated.id));
    await send(seated, 'PUT', `${base}/midpoint/votes/${cafeIds.middle}`);
    await send(seated, 'POST', `${base}/rsvp`, { status: 'declined' });
    const dto = await midpoint(host);
    expect(dto.locatedCount).toBe(1);
    const rows = await db
      .select()
      .from(meetupOrigins)
      .where(eq(meetupOrigins.userId, w.users.seated.id));
    expect(rows).toEqual([]);
    await db
      .update(meetupParticipants)
      .set(before!)
      .where(eq(meetupParticipants.userId, w.users.seated.id));
  });
});

describe('access and cleanup', () => {
  it('is closed to people who have not joined', async () => {
    expect((await send(other, 'GET', `${base}/midpoint`)).status).toBe(403);
    expect((await send(other, 'PUT', `${base}/midpoint/origin`, WEST)).status).toBe(403);
    const outsider = w.appFor(w.users.outsider);
    expect((await send(outsider, 'GET', `${base}/midpoint`)).status).toBe(404);
  });

  it('deletes pins once the meetup is over', async () => {
    await send(host, 'PUT', `${base}/midpoint/origin`, WEST);
    await purgeEndedOrigins();
    expect((await midpoint(host)).locatedCount).toBe(1);

    await db
      .update(meetups)
      .set({ startsAt: new Date(Date.now() - 13 * 3_600_000) })
      .where(eq(meetups.id, w.meetupId));
    expect(await midpoint(host)).toMatchObject({ open: false, people: [], candidates: [] });
    expect((await send(host, 'PUT', `${base}/midpoint/origin`, WEST)).status).toBe(409);
    await purgeEndedOrigins();
    const rows = await db
      .select()
      .from(meetupOrigins)
      .where(eq(meetupOrigins.meetupId, w.meetupId));
    expect(rows).toEqual([]);
  });

  it('deletes pins when the meetup is cancelled', async () => {
    await send(host, 'PUT', `${base}/midpoint/origin`, WEST);
    expect((await send(host, 'DELETE', base)).status).toBe(204);
    const rows = await db
      .select()
      .from(meetupOrigins)
      .where(eq(meetupOrigins.meetupId, w.meetupId));
    expect(rows).toEqual([]);
  });
});

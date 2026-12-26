import type { Area } from '@onboard/shared';
import { and, asc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/client.js';
import {
  cafes,
  meetupCafeVotes,
  meetupOrigins,
  meetups,
  userAreas,
} from '../../db/schema/index.js';
import { publicCafeWhere } from '../cafes/visibility.js';
import type { Executor } from '../events/repo.js';

const FALLBACK_LENGTH_HOURS = 12;

export function meetupEndsAt(meetup: { startsAt: Date; endsAt: Date | null }): Date {
  return (
    meetup.endsAt ?? new Date(meetup.startsAt.getTime() + FALLBACK_LENGTH_HOURS * 60 * 60 * 1000)
  );
}

const area = { lat: userAreas.lat, lng: userAreas.lng };

export async function findArea(userId: string): Promise<Area | null> {
  const [row] = await db.select(area).from(userAreas).where(eq(userAreas.userId, userId));
  return row ?? null;
}

export async function saveArea(userId: string, value: Area): Promise<void> {
  await db
    .insert(userAreas)
    .values({ userId, ...value })
    .onConflictDoUpdate({ target: userAreas.userId, set: { ...value, updatedAt: new Date() } });
}

export async function deleteArea(userId: string): Promise<void> {
  await db.delete(userAreas).where(eq(userAreas.userId, userId));
}

export async function findAreas(userIds: string[]): Promise<Map<string, Area>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ userId: userAreas.userId, ...area })
    .from(userAreas)
    .where(inArray(userAreas.userId, userIds));
  return new Map(rows.map(({ userId, ...value }) => [userId, value]));
}

export type OriginRow = typeof meetupOrigins.$inferSelect;

export function listOrigins(meetupId: string): Promise<OriginRow[]> {
  return db
    .select()
    .from(meetupOrigins)
    .where(eq(meetupOrigins.meetupId, meetupId))
    .orderBy(asc(meetupOrigins.createdAt), asc(meetupOrigins.id));
}

export async function saveOrigin(
  value: Pick<OriginRow, 'meetupId' | 'userId' | 'guestName' | 'enteredBy' | 'lat' | 'lng'>,
): Promise<void> {
  await db
    .insert(meetupOrigins)
    .values(value)
    .onConflictDoUpdate({
      target: [meetupOrigins.meetupId, meetupOrigins.userId, meetupOrigins.enteredBy],
      set: { lat: value.lat, lng: value.lng },
    });
}

export async function deleteSelfOrigin(meetupId: string, userId: string): Promise<void> {
  await db
    .delete(meetupOrigins)
    .where(
      and(
        eq(meetupOrigins.meetupId, meetupId),
        eq(meetupOrigins.userId, userId),
        eq(meetupOrigins.enteredBy, 'self'),
      ),
    );
}

export async function deleteHostOrigin(meetupId: string, originId: string): Promise<boolean> {
  const rows = await db
    .delete(meetupOrigins)
    .where(
      and(
        eq(meetupOrigins.id, originId),
        eq(meetupOrigins.meetupId, meetupId),
        eq(meetupOrigins.enteredBy, 'host'),
      ),
    )
    .returning({ id: meetupOrigins.id });
  return rows.length > 0;
}

export async function deleteMeetupOrigins(meetupId: string, executor: Executor): Promise<void> {
  await executor.delete(meetupOrigins).where(eq(meetupOrigins.meetupId, meetupId));
}

export async function deleteMemberMidpointData(
  meetupId: string,
  userId: string,
  executor: Executor,
): Promise<void> {
  await executor
    .delete(meetupOrigins)
    .where(and(eq(meetupOrigins.meetupId, meetupId), eq(meetupOrigins.userId, userId)));
  await executor
    .delete(meetupCafeVotes)
    .where(and(eq(meetupCafeVotes.meetupId, meetupId), eq(meetupCafeVotes.userId, userId)));
}

export async function purgeEndedOrigins(): Promise<number> {
  const ended = db
    .select({ id: meetups.id })
    .from(meetups)
    .where(
      sql`${meetups.status} = 'cancelled' or coalesce(${meetups.endsAt}, ${meetups.startsAt} + make_interval(hours => ${FALLBACK_LENGTH_HOURS})) < now()`,
    );
  const rows = await db
    .delete(meetupOrigins)
    .where(inArray(meetupOrigins.meetupId, ended))
    .returning({ id: meetupOrigins.id });
  return rows.length;
}

export interface LocatedCafe extends Area {
  id: string;
  slug: string;
  name: string;
  addressLine: string;
}

export async function listLocatedCafes(where?: SQL): Promise<LocatedCafe[]> {
  const rows = await db
    .select({
      id: cafes.id,
      slug: cafes.slug,
      name: cafes.name,
      addressLine: cafes.addressLine,
      lat: cafes.lat,
      lng: cafes.lng,
    })
    .from(cafes)
    .where(and(publicCafeWhere(), isNotNull(cafes.lat), isNotNull(cafes.lng), where))
    .orderBy(asc(cafes.name));
  return rows.map((row) => ({ ...row, lat: Number(row.lat), lng: Number(row.lng) }));
}

export const isLocatedCafe = async (cafeId: string): Promise<boolean> =>
  (await listLocatedCafes(eq(cafes.id, cafeId))).length > 0;

export function listVotes(meetupId: string): Promise<{ userId: string; cafeId: string }[]> {
  return db
    .select({ userId: meetupCafeVotes.userId, cafeId: meetupCafeVotes.cafeId })
    .from(meetupCafeVotes)
    .where(eq(meetupCafeVotes.meetupId, meetupId));
}

export async function addVote(meetupId: string, userId: string, cafeId: string): Promise<void> {
  await db.insert(meetupCafeVotes).values({ meetupId, userId, cafeId }).onConflictDoNothing();
}

export async function removeVote(meetupId: string, userId: string, cafeId: string): Promise<void> {
  await db
    .delete(meetupCafeVotes)
    .where(
      and(
        eq(meetupCafeVotes.meetupId, meetupId),
        eq(meetupCafeVotes.userId, userId),
        eq(meetupCafeVotes.cafeId, cafeId),
      ),
    );
}

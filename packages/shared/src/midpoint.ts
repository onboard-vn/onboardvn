import { z } from 'zod';

export const MIDPOINT_MIN_ORIGINS = 2;
export const MIDPOINT_CANDIDATE_LIMIT = 8;
/** Stored as the address of a meetup whose group has not picked a café yet. */
export const UNDECIDED_VENUE_LABEL = 'Chưa chốt quán';

const OUTSIDE_VIETNAM = 'Vị trí phải nằm trong Việt Nam';
/** About 1 km, so that shared distances cannot reveal an exact address. */
const roundToArea = (value: number) => Math.round(value * 100) / 100;

const latSchema = z
  .number()
  .min(8, OUTSIDE_VIETNAM)
  .max(24, OUTSIDE_VIETNAM)
  .transform(roundToArea);
const lngSchema = z
  .number()
  .min(102, OUTSIDE_VIETNAM)
  .max(110, OUTSIDE_VIETNAM)
  .transform(roundToArea);

export const areaSchema = z.object({ lat: latSchema, lng: lngSchema });
export type Area = z.infer<typeof areaSchema>;

export const hostOriginInputSchema = z
  .object({
    lat: latSchema,
    lng: lngSchema,
    userId: z.string().min(1).optional(),
    guestName: z.string().trim().min(1).max(60).optional(),
  })
  .refine((input) => (input.userId === undefined) !== (input.guestName === undefined), {
    message: 'Cần chọn một người hoặc nhập tên khách',
    path: ['guestName'],
  });
export type HostOriginInput = z.infer<typeof hostOriginInputSchema>;

export const midpointOriginParamSchema = z.object({ id: z.uuid(), originId: z.uuid() });
export const midpointVoteParamSchema = z.object({ id: z.uuid(), cafeId: z.uuid() });

export interface MyAreaDto {
  area: Area | null;
}

export type OriginSource = 'self' | 'profile' | 'host';

export interface MidpointPersonDto {
  key: string;
  userId: string | null;
  name: string;
  located: boolean;
  /** Set only for the meetup creator, who may delete what they entered. */
  hostOriginId: string | null;
}

export interface MidpointCandidateDto {
  cafe: { id: string; slug: string; name: string; addressLine: string };
  farthestKm: number;
  averageKm: number;
  viewerKm: number | null;
  votes: number;
  viewerVoted: boolean;
}

export interface MidpointDto {
  open: boolean;
  canManage: boolean;
  viewer: { source: OriginSource | null; pin: Area | null };
  people: MidpointPersonDto[];
  locatedCount: number;
  candidates: MidpointCandidateDto[];
}

const EARTH_RADIUS_KM = 6371;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

export function distanceKm(a: Area, b: Area): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const roundKm = (km: number) => Math.round(km * 2) / 2;

export function rankMidpointCafes<T extends Area>(
  origins: Area[],
  cafes: T[],
): { cafe: T; farthestKm: number; averageKm: number }[] {
  if (origins.length === 0) return [];
  return cafes
    .map((cafe) => {
      const distances = origins.map((origin) => distanceKm(origin, cafe));
      return {
        cafe,
        farthestKm: Math.max(...distances),
        averageKm: distances.reduce((sum, km) => sum + km, 0) / distances.length,
      };
    })
    .sort((a, b) => a.farthestKm - b.farthestKm || a.averageKm - b.averageKm);
}

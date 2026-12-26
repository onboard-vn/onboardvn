import { describe, expect, it } from 'vitest';
import { areaSchema, distanceKm, hostOriginInputSchema, rankMidpointCafes } from './midpoint.js';

const hanoi = { lat: 21.03, lng: 105.85 };
const haiphong = { lat: 20.86, lng: 106.68 };

describe('midpoint', () => {
  it('measures great-circle distance', () => {
    expect(distanceKm(hanoi, hanoi)).toBe(0);
    expect(distanceKm(hanoi, haiphong)).toBeGreaterThan(85);
    expect(distanceKm(hanoi, haiphong)).toBeLessThan(92);
  });

  it('prefers the café with the shortest longest trip, not the lowest average', () => {
    const origins = [
      { lat: 21, lng: 105.8 },
      { lat: 21, lng: 105.8 },
      { lat: 21, lng: 105.9 },
    ];
    const ranked = rankMidpointCafes(origins, [
      { id: 'near-two', lat: 21, lng: 105.8 },
      { id: 'middle', lat: 21, lng: 105.85 },
    ]);
    expect(ranked.map((r) => r.cafe.id)).toEqual(['middle', 'near-two']);
    expect(ranked[1]!.averageKm).toBeLessThan(ranked[0]!.averageKm);
  });

  it('breaks a tie on the longest trip by average', () => {
    const origins = [
      { lat: 21, lng: 105.8 },
      { lat: 21, lng: 105.8 },
      { lat: 21, lng: 105.9 },
    ];
    const ranked = rankMidpointCafes(origins, [
      { id: 'near-one', lat: 21, lng: 105.9 },
      { id: 'near-two', lat: 21, lng: 105.8 },
    ]);
    expect(ranked[0]!.cafe.id).toBe('near-two');
  });

  it('returns nothing without origins', () => {
    expect(rankMidpointCafes([], [{ lat: 21, lng: 105.8 }])).toEqual([]);
  });

  it('keeps only an approximate area and rejects places outside Vietnam', () => {
    expect(areaSchema.parse({ lat: 21.028511, lng: 105.804817 })).toEqual({
      lat: 21.03,
      lng: 105.8,
    });
    expect(areaSchema.safeParse({ lat: 48.85, lng: 2.35 }).success).toBe(false);
  });

  it('needs exactly one of a member or a guest name', () => {
    expect(hostOriginInputSchema.safeParse({ ...hanoi }).success).toBe(false);
    expect(hostOriginInputSchema.safeParse({ ...hanoi, guestName: 'Mai' }).success).toBe(true);
    expect(
      hostOriginInputSchema.safeParse({ ...hanoi, guestName: 'Mai', userId: 'u1' }).success,
    ).toBe(false);
  });
});

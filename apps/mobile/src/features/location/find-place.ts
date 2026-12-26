export interface FoundPlace {
  lat: number;
  lng: number;
  label: string;
}

export async function searchPlaces(query: string): Promise<FoundPlace[]> {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=vn&limit=5&q=${encodeURIComponent(query)}`,
  );
  if (!res.ok) throw new Error('search failed');
  const rows = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  return rows.map((r) => ({ lat: Number(r.lat), lng: Number(r.lon), label: r.display_name }));
}

export const canLocate = () => !!globalThis.navigator?.geolocation;

export function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  const geo = globalThis.navigator?.geolocation;
  if (!geo) return Promise.resolve(null);
  return new Promise((resolve) =>
    geo.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      () => resolve(null),
      { maximumAge: 5 * 60 * 1000, timeout: 10000 },
    ),
  );
}

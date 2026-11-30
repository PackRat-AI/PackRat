import type { OfflineAreaBounds } from '../types';

/** The address fields a reverse geocode returns that can name an area. */
export type PlaceFields = {
  name?: string | null;
  street?: string | null;
  city?: string | null;
  subregion?: string | null;
  region?: string | null;
};

// A house number or plus code, never a landmark.
const HAS_DIGIT = /\d/;

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/**
 * The name a framed area takes from the place at its centre: a park or landmark, else the town,
 * else the county, else the state. The geocoder's `name` is a landmark only when it is not part of
 * a street address (a house number, or the street itself), so those are skipped.
 */
export function placeNameFrom(place: PlaceFields | undefined): string | null {
  if (!place) return null;
  const name = clean(place.name);
  const street = clean(place.street);
  const landmark = name && !street && !HAS_DIGIT.test(name) ? name : null;
  return landmark ?? clean(place.city) ?? clean(place.subregion) ?? clean(place.region);
}

/** The centre of a frame, where its name is looked up. */
export function boundsCenter(bounds: OfflineAreaBounds): { latitude: number; longitude: number } {
  return {
    latitude: (bounds.south + bounds.north) / 2,
    longitude: (bounds.west + bounds.east) / 2,
  };
}

/** The name saved: what the user typed, else the place in the frame, else the fallback. */
export function resolveAreaName({
  typed,
  placeName,
  fallback,
}: {
  typed: string;
  placeName: string | null;
  fallback: string;
}): string {
  return typed.trim() || placeName || fallback;
}

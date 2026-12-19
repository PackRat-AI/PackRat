/** The parts of a reverse-geocode result a place name is built from. */
export interface GeocodeNameParts {
  city?: string | null;
  region?: string | null;
  country?: string | null;
}

/**
 * The name to show for a device position: its town, else its region, else its country, else the
 * rounded coordinates when the lookup found nothing.
 */
export function placeNameFromGeocode({
  geocode,
  latitude,
  longitude,
}: {
  geocode: GeocodeNameParts | null | undefined;
  latitude: number;
  longitude: number;
}): string {
  return (
    geocode?.city ??
    geocode?.region ??
    geocode?.country ??
    `${latitude.toFixed(2)}, ${longitude.toFixed(2)}`
  );
}

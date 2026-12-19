import { describe, expect, it } from 'vitest';
import { placeNameFromGeocode } from '../placeNameFromGeocode';

const coords = { latitude: 37.74861, longitude: -119.58789 };

describe('placeNameFromGeocode', () => {
  it('prefers the town', () => {
    expect(
      placeNameFromGeocode({
        ...coords,
        geocode: { city: 'Mariposa', region: 'California', country: 'United States' },
      }),
    ).toBe('Mariposa');
  });

  it('falls back to the region when there is no town', () => {
    expect(
      placeNameFromGeocode({
        ...coords,
        geocode: { city: null, region: 'California', country: 'United States' },
      }),
    ).toBe('California');
  });

  it('falls back to the country when there is no town or region', () => {
    expect(
      placeNameFromGeocode({ ...coords, geocode: { city: null, country: 'United States' } }),
    ).toBe('United States');
  });

  it('uses rounded coordinates when the lookup found nothing', () => {
    expect(placeNameFromGeocode({ ...coords, geocode: undefined })).toBe('37.75, -119.59');
  });
});

import { describe, expect, it } from 'vitest';
import { boundsCenter, placeNameFrom, resolveAreaName } from '../areaName';

describe('placeNameFrom', () => {
  it('prefers a landmark that is not a street address', () => {
    expect(
      placeNameFrom({ name: 'Yosemite Valley', street: null, city: 'Mariposa', region: 'CA' }),
    ).toBe('Yosemite Valley');
  });

  it('skips a house number and falls back to the town', () => {
    expect(placeNameFrom({ name: '1600', street: 'Main St', city: 'Bishop', region: 'CA' })).toBe(
      'Bishop',
    );
  });

  it('skips a name that is the street itself', () => {
    expect(placeNameFrom({ name: 'Tioga Rd', street: 'Tioga Rd', city: 'Lee Vining' })).toBe(
      'Lee Vining',
    );
  });

  it('skips a name with digits such as a plus code', () => {
    expect(placeNameFrom({ name: '9C4X+2F', street: null, subregion: 'Inyo County' })).toBe(
      'Inyo County',
    );
  });

  it('falls back from town to county to state', () => {
    expect(placeNameFrom({ subregion: 'Mono County', region: 'California' })).toBe('Mono County');
    expect(placeNameFrom({ city: '  ', region: 'California' })).toBe('California');
  });

  it('returns null when nothing names the place', () => {
    expect(placeNameFrom(undefined)).toBeNull();
    expect(placeNameFrom({ name: null, city: '' })).toBeNull();
  });
});

describe('boundsCenter', () => {
  it('returns the midpoint of the frame', () => {
    expect(boundsCenter({ south: 37.7, west: -119.7, north: 37.8, east: -119.5 })).toEqual({
      latitude: 37.75,
      longitude: -119.6,
    });
  });
});

describe('resolveAreaName', () => {
  it('keeps what the user typed, trimmed', () => {
    expect(
      resolveAreaName({ typed: '  Base camp ', placeName: 'Bishop', fallback: 'Map Area' }),
    ).toBe('Base camp');
  });

  it('uses the place name when the field is blank', () => {
    expect(resolveAreaName({ typed: '   ', placeName: 'Bishop', fallback: 'Map Area' })).toBe(
      'Bishop',
    );
  });

  it('uses the fallback when there is no place name', () => {
    expect(resolveAreaName({ typed: '', placeName: null, fallback: 'Map Area' })).toBe('Map Area');
  });
});

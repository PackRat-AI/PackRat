import { describe, expect, it } from 'vitest';
import {
  buildHomeSections,
  filterHomeSections,
  greetingName,
  greetingPeriod,
  type HomeFeatureFlags,
  HomeRowId,
} from '../homeSections';

const allOff: HomeFeatureFlags = {
  enableTrips: false,
  enableTripStats: false,
  enablePackTemplates: false,
  enableShoppingList: false,
  enableSharedPacks: false,
  enableFeed: false,
  enableTrailConditions: false,
  enableOfflineMaps: false,
  enableWildlifeIdentification: false,
};
const allOn: HomeFeatureFlags = Object.fromEntries(
  Object.keys(allOff).map((key) => [key, true]),
) as HomeFeatureFlags;

describe('buildHomeSections', () => {
  it('always shows Plan, Organize and Explore in that order', () => {
    expect(buildHomeSections(allOff).map((s) => s.id)).toEqual(['plan', 'organize', 'explore']);
  });

  it('shows only the always-on rows when every flag is off', () => {
    expect(buildHomeSections(allOff).map((s) => s.rows)).toEqual([
      ['my-packs', 'weather', 'ask-packrat-ai'],
      ['gear-inventory', 'season-suggestions'],
      ['guides', 'catalog'],
    ]);
  });

  it('adds every gated row when every flag is on', () => {
    expect(buildHomeSections(allOn).map((s) => s.rows)).toEqual([
      ['my-packs', 'weather', 'trips', 'trip-stats', 'ask-packrat-ai'],
      ['gear-inventory', 'season-suggestions', 'pack-templates', 'shopping-list', 'shared-packs'],
      ['guides', 'catalog', 'feed', 'trail-conditions', 'offline-maps', 'wildlife'],
    ]);
  });

  it('hides Trip Stats when trips are off even if stats are on', () => {
    const rows = buildHomeSections({ ...allOff, enableTripStats: true }).flatMap((s) => s.rows);
    expect(rows).not.toContain(HomeRowId.TripStats);
  });
});

describe('filterHomeSections', () => {
  const sections = buildHomeSections(allOff);
  const terms = (row: string) => (row === 'weather' ? ['Weather', 'forecast'] : [row]);

  it('returns every section for a blank query', () => {
    expect(filterHomeSections({ sections, query: '   ', searchTerms: terms })).toEqual(sections);
  });

  it('matches keywords case-insensitively and drops empty sections', () => {
    expect(filterHomeSections({ sections, query: 'FORE', searchTerms: terms })).toEqual([
      { id: 'plan', rows: ['weather'] },
    ]);
  });

  it('returns nothing when no row matches', () => {
    expect(filterHomeSections({ sections, query: 'zzz', searchTerms: terms })).toEqual([]);
  });
});

describe('greetingPeriod', () => {
  it.each([
    [5, 'morning'],
    [11, 'morning'],
    [12, 'afternoon'],
    [16, 'afternoon'],
    [17, 'evening'],
    [23, 'evening'],
    [0, 'evening'],
    [4, 'evening'],
  ])('hour %i is %s', (hour, period) => {
    expect(greetingPeriod(hour)).toBe(period);
  });
});

describe('greetingName', () => {
  it('trims the first name', () => {
    expect(greetingName('  Sam ')).toBe('Sam');
  });

  it('drops an email used as a name, and missing names', () => {
    expect(greetingName('sam@example.com')).toBe('');
    expect(greetingName(null)).toBe('');
    expect(greetingName(undefined)).toBe('');
  });
});

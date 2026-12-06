import { describe, expect, it } from 'vitest';
import {
  buildHomeSections,
  filterHomeSections,
  greetingName,
  greetingPeriod,
  type HomeFeatureFlags,
  homeStatsLine,
} from '../homeSections';

const allOff: HomeFeatureFlags = {
  enableTrips: false,
  enablePackTemplates: false,
  enableGearInventory: false,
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
      ['weather', 'season-suggestions', 'ask-packrat-ai'],
      ['my-packs'],
      ['guides', 'catalog'],
    ]);
  });

  it('adds every gated row when every flag is on', () => {
    expect(buildHomeSections(allOn).map((s) => s.rows)).toEqual([
      [
        'trips',
        'weather',
        'trail-conditions',
        'season-suggestions',
        'offline-maps',
        'ask-packrat-ai',
      ],
      ['my-packs', 'shared-packs', 'pack-templates', 'gear-inventory', 'shopping-list'],
      ['guides', 'catalog', 'feed', 'wildlife'],
    ]);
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

describe('homeStatsLine', () => {
  const none = { trips: 0, distance: null };

  it('is null before any trip has finished', () => {
    expect(homeStatsLine({ hasTrips: false, thisYear: none, totals: none })).toBeNull();
  });

  it("counts this year's trips once the year has one", () => {
    expect(
      homeStatsLine({
        hasTrips: true,
        thisYear: { trips: 4, distance: 61_000 },
        totals: { trips: 9, distance: 140_000 },
      }),
    ).toEqual({ scope: 'thisYear', trips: 4, distance: 61_000 });
  });

  it('falls back to every trip so far, dropping a zero distance', () => {
    expect(
      homeStatsLine({ hasTrips: true, thisYear: none, totals: { trips: 3, distance: 0 } }),
    ).toEqual({ scope: 'allTime', trips: 3, distance: null });
  });
});

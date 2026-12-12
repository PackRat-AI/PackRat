export const HomeRowId = Object.freeze({
  MyPacks: 'my-packs',
  Weather: 'weather',
  Trips: 'trips',
  TrailConditions: 'trail-conditions',
  AskPackRatAi: 'ask-packrat-ai',
  GearInventory: 'gear-inventory',
  SeasonSuggestions: 'season-suggestions',
  PackTemplates: 'pack-templates',
  ShoppingList: 'shopping-list',
  SharedPacks: 'shared-packs',
  Guides: 'guides',
  Catalog: 'catalog',
  Feed: 'feed',
  OfflineMaps: 'offline-maps',
  Wildlife: 'wildlife',
} as const);

export type HomeRowId = (typeof HomeRowId)[keyof typeof HomeRowId];
export type HomeSectionId = 'plan' | 'organize' | 'explore';
export type HomeSection = { id: HomeSectionId; rows: HomeRowId[] };

export type HomeFeatureFlags = {
  enableTrips: boolean;
  enablePackTemplates: boolean;
  enableGearInventory: boolean;
  enableShoppingList: boolean;
  enableSharedPacks: boolean;
  enableFeed: boolean;
  enableTrailConditions: boolean;
  enableOfflineMaps: boolean;
  enableWildlifeIdentification: boolean;
};

/** Home's three groups, holding only the rows for features that are open to the user. */
export function buildHomeSections(flags: HomeFeatureFlags): HomeSection[] {
  return [
    {
      id: 'plan',
      rows: [
        ...(flags.enableTrips ? [HomeRowId.Trips] : []),
        HomeRowId.Weather,
        ...(flags.enableTrailConditions ? [HomeRowId.TrailConditions] : []),
        HomeRowId.SeasonSuggestions,
        ...(flags.enableOfflineMaps ? [HomeRowId.OfflineMaps] : []),
        HomeRowId.AskPackRatAi,
      ],
    },
    {
      id: 'organize',
      rows: [
        HomeRowId.MyPacks,
        ...(flags.enableSharedPacks ? [HomeRowId.SharedPacks] : []),
        ...(flags.enablePackTemplates ? [HomeRowId.PackTemplates] : []),
        ...(flags.enableGearInventory ? [HomeRowId.GearInventory] : []),
        ...(flags.enableShoppingList ? [HomeRowId.ShoppingList] : []),
      ],
    },
    {
      id: 'explore',
      rows: [
        HomeRowId.Guides,
        HomeRowId.Catalog,
        ...(flags.enableFeed ? [HomeRowId.Feed] : []),
        ...(flags.enableWildlifeIdentification ? [HomeRowId.Wildlife] : []),
      ],
    },
  ];
}

/**
 * Keeps the rows whose title or keywords contain the query, dropping groups left empty. A blank
 * query returns every group untouched.
 */
export function filterHomeSections({
  sections,
  query,
  searchTerms,
}: {
  sections: readonly HomeSection[];
  query: string;
  searchTerms: (row: HomeRowId) => readonly string[];
}): HomeSection[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...sections];
  return sections
    .map((section) => ({
      ...section,
      rows: section.rows.filter((row) =>
        searchTerms(row).some((term) => term.toLowerCase().includes(needle)),
      ),
    }))
    .filter((section) => section.rows.length > 0);
}

/** "Good morning" from 5am, "Good afternoon" from noon, "Good evening" from 5pm. */
export function greetingPeriod(hour: number): 'morning' | 'afternoon' | 'evening' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  return 'evening';
}

/** A first name fit to greet with: trimmed, and never an email address used as a name. */
export function greetingName(firstName: string | null | undefined): string {
  const name = firstName?.trim() ?? '';
  return name.includes('@') ? '' : name;
}

type StatsTotals = { trips: number; distance: number | null };

/**
 * What the greeting's stats line counts: this year's trips once the year has one, otherwise
 * every trip so far. Null before any trip has finished, when the plain subtitle shows instead.
 */
export function homeStatsLine({
  hasTrips,
  thisYear,
  totals,
}: {
  hasTrips: boolean;
  thisYear: StatsTotals;
  totals: StatsTotals;
}): { scope: 'thisYear' | 'allTime'; trips: number; distance: number | null } | null {
  if (!hasTrips) return null;
  const scope = thisYear.trips > 0 ? 'thisYear' : 'allTime';
  const picked = scope === 'thisYear' ? thisYear : totals;
  return { scope, trips: picked.trips, distance: picked.distance ? picked.distance : null };
}

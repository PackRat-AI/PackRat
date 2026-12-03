import { isObject } from '@packrat/guards';

const GAP_PREFIX = 'gap ';

const FeatureFlag = Object.freeze({
  EnableOAuth: 'enableOAuth',
  EnableTrips: 'enableTrips',
  EnablePackInsights: 'enablePackInsights',
  EnableShoppingList: 'enableShoppingList',
  EnableGearInventory: 'enableGearInventory',
  EnableSharedPacks: 'enableSharedPacks',
  EnablePackTemplates: 'enablePackTemplates',
  EnableTrailConditions: 'enableTrailConditions',
  EnableTrailConditionNotifications: 'enableTrailConditionNotifications',
  EnableFeed: 'enableFeed',
  EnableWildlifeIdentification: 'enableWildlifeIdentification',
  EnableOfflineWildlifeID: 'enableOfflineWildlifeID',
  EnableLocalAI: 'enableLocalAI',
  EnableAppleLocalAI: 'enableAppleLocalAI',
  EnableTrails: 'enableTrails',
  EnableRevenueCat: 'enableRevenueCat',
  EnableWeatherMonitoring: 'enableWeatherMonitoring',
  EnableTripReminders: 'enableTripReminders',
  EnableSafetyCheckIn: 'enableSafetyCheckIn',
  EnableTripStats: 'enableTripStats',
  EnableVoiceCommands: 'enableVoiceCommands',
  EnableTripWeather: 'enableTripWeather',
  EnableOfflineMaps: 'enableOfflineMaps',
  EnableIntroScreens: 'enableIntroScreens',
});

const DashboardTileId = Object.freeze({
  CurrentPack: 'current-pack',
  RecentPacks: 'recent-packs',
  SeasonSuggestions: 'season-suggestions',
  AskPackRatAi: 'ask-packrat-ai',
  ReportedAiContent: 'reported-ai-content',
  AiPacks: 'ai-packs',
  PackStats: 'pack-stats',
  WeightAnalysis: 'weight-analysis',
  PackCategories: 'pack-categories',
  UpcomingTrips: 'upcoming-trips',
  TripStats: 'trip-stats',
  TrailConditions: 'trail-conditions',
  OfflineMaps: 'offline-maps',
  Weather: 'weather',
  GearInventory: 'gear-inventory',
  ShoppingList: 'shopping-list',
  SharedPacks: 'shared-packs',
  PackTemplates: 'pack-templates',
  Feed: 'feed',
  Guides: 'guides',
  Wildlife: 'wildlife',
});

const DashboardLayoutId = Object.freeze({
  Gap1: `${GAP_PREFIX}1`,
  Gap15: `${GAP_PREFIX}1.5`,
  Gap2: `${GAP_PREFIX}2`,
  Gap3: `${GAP_PREFIX}3`,
  Gap4: `${GAP_PREFIX}4`,
});

function deepFreeze<T>(value: T): Readonly<T> {
  if (!isObject(value)) return value;
  if (Object.isFrozen(value)) return value;

  // safe-cast: value is narrowed to non-null object by isObject() guard above
  for (const nestedValue of Object.values(value as Record<string, unknown>)) {
    deepFreeze(nestedValue);
  }

  return Object.freeze(value);
}

const APP_CONFIG_SOURCE = {
  featureFlags: {
    [FeatureFlag.EnableOAuth]: true,
    [FeatureFlag.EnableTrips]: true,
    [FeatureFlag.EnablePackInsights]: false,
    [FeatureFlag.EnableShoppingList]: false,
    [FeatureFlag.EnableGearInventory]: false,
    [FeatureFlag.EnableSharedPacks]: false,
    [FeatureFlag.EnablePackTemplates]: true,
    [FeatureFlag.EnableTrailConditions]: true,
    [FeatureFlag.EnableTrailConditionNotifications]: false,
    [FeatureFlag.EnableFeed]: false,
    [FeatureFlag.EnableWildlifeIdentification]: false,
    [FeatureFlag.EnableOfflineWildlifeID]: false,
    [FeatureFlag.EnableLocalAI]: true,
    [FeatureFlag.EnableAppleLocalAI]: false,
    [FeatureFlag.EnableTrails]: false,
    [FeatureFlag.EnableRevenueCat]: true,
    [FeatureFlag.EnableWeatherMonitoring]: false,
    [FeatureFlag.EnableTripReminders]: false,
    [FeatureFlag.EnableSafetyCheckIn]: false,
    [FeatureFlag.EnableTripStats]: false,
    [FeatureFlag.EnableVoiceCommands]: false,
    [FeatureFlag.EnableTripWeather]: false,
    [FeatureFlag.EnableOfflineMaps]: false,
    [FeatureFlag.EnableIntroScreens]: false,
  },
  dashboard: {
    gapPrefix: GAP_PREFIX,
    strings: {
      searchPlaceholder: 'Search...',
      resultSingular: 'result',
      resultPlural: 'results',
    },
    layout: {
      base: [
        DashboardTileId.CurrentPack,
        DashboardTileId.Weather,
        DashboardTileId.RecentPacks,
        DashboardTileId.SeasonSuggestions,
        DashboardLayoutId.Gap1,
        DashboardTileId.AskPackRatAi,
        DashboardTileId.ReportedAiContent,
        DashboardTileId.AiPacks,
        DashboardLayoutId.Gap15,
        DashboardTileId.PackStats,
        DashboardTileId.WeightAnalysis,
        DashboardTileId.PackCategories,
      ],
      gearSection: [DashboardLayoutId.Gap3, DashboardTileId.GearInventory],
      footerSection: [DashboardLayoutId.Gap4, DashboardTileId.Guides],
      conditional: {
        tripsOrTrailSpacer: DashboardLayoutId.Gap2,
        trips: DashboardTileId.UpcomingTrips,
        tripStats: DashboardTileId.TripStats,
        trailConditions: DashboardTileId.TrailConditions,
        offlineMaps: DashboardTileId.OfflineMaps,
        shoppingList: DashboardTileId.ShoppingList,
        sharedPacks: DashboardTileId.SharedPacks,
        packTemplates: DashboardTileId.PackTemplates,
        feed: DashboardTileId.Feed,
        wildlife: DashboardTileId.Wildlife,
      },
    },
  },
} as const;

const APP_CONFIG = deepFreeze(APP_CONFIG_SOURCE);

export { APP_CONFIG, DashboardLayoutId, DashboardTileId, FeatureFlag };

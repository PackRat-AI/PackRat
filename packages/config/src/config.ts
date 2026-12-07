import { isObject } from '@packrat/guards';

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
  EnableDuplicatePacks: 'enableDuplicatePacks',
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
    [FeatureFlag.EnableDuplicatePacks]: false,
  },
} as const;

const APP_CONFIG = deepFreeze(APP_CONFIG_SOURCE);

export { APP_CONFIG, FeatureFlag };

import * as Sentry from '@sentry/react-native';
import { preferencesStore } from 'expo-app/features/auth/store/preferences';
import { tripReminderSettingsStore } from 'expo-app/features/trips/store/tripReminders';
import { voiceSettingsStore } from 'expo-app/features/voice-commands/store/voiceSettings';
import {
  getDefaultSpeedUnit,
  getDefaultTemperatureUnit,
  getDefaultWeightUnit,
} from 'expo-app/lib/unitDefaults';

/**
 * Settings › Advanced › Reset all preferences: units, trip reminders and voice back to their
 * defaults. Packs, trips, the account and anything kept on the server are left alone.
 */
export function resetPreferences() {
  Sentry.addBreadcrumb({ category: 'settings', message: 'Reset all preferences', level: 'info' });
  preferencesStore.assign({
    weightUnit: getDefaultWeightUnit(),
    temperatureUnit: getDefaultTemperatureUnit(),
    speedUnit: getDefaultSpeedUnit(),
  });
  tripReminderSettingsStore.enabled.set(true);
  voiceSettingsStore.assign({
    enabled: true,
    spokenAnswers: true,
    wakeWord: false,
    headsetShortcut: true,
    guidanceTurns: true,
    guidanceMilestones: true,
    guidanceOffRoute: true,
    guidanceVibrateOnly: false,
    safetyAlertsSpoken: true,
  });
}

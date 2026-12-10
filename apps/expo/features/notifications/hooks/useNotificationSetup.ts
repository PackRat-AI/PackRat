import { useQueryClient } from '@tanstack/react-query';
import { useTrailReportAlertsEnabled } from 'expo-app/features/trail-conditions/hooks/useTrailReportAlerts';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { refreshPushRegistration } from '../lib/pushRegistration';
import { notificationRoute, sharedPackEventOf } from '../utils/notificationRoute';

// Show pushes that arrive while the app is open, as the system would otherwise
// drop them silently.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Mount once inside the signed-in app. Keeps this device's push token current
 * and opens the right screen when the user taps a notification, including the
 * one that cold-started the app.
 */
export function useNotificationSetup({ isAuthed }: { isAuthed: boolean }) {
  // These features receive server pushes: weather alerts at watched places and
  // at an upcoming trip's destination, and new trail reports for a trip.
  const monitoringEnabled = useFeatureFlag('enableWeatherMonitoring');
  const tripRemindersEnabled = useFeatureFlag('enableTripReminders');
  const tripWeatherEnabled = useFeatureFlag('enableTripWeather');
  const trailReportsEnabled = useTrailReportAlertsEnabled();
  const sharedPacksEnabled = useFeatureFlag('enableSharedPacks');
  const pushEnabled =
    monitoringEnabled ||
    tripRemindersEnabled ||
    tripWeatherEnabled ||
    trailReportsEnabled ||
    sharedPacksEnabled;
  const queryClient = useQueryClient();
  const lastResponse = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!isAuthed || !pushEnabled) return;
    refreshPushRegistration();
    const subscription = Notifications.addPushTokenListener(() => {
      refreshPushRegistration();
    });
    return () => subscription.remove();
  }, [isAuthed, pushEnabled]);

  useEffect(() => {
    if (!isAuthed || !lastResponse) return;
    if (lastResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = lastResponse.notification.request.content.data;
    // Invites, joins and removals change both the lists and the pack's members.
    if (sharedPackEventOf(data)) void queryClient.invalidateQueries({ queryKey: ['shared-packs'] });
    const route = notificationRoute(data);
    if (route) router.push(route);
    Notifications.clearLastNotificationResponseAsync();
  }, [isAuthed, lastResponse, queryClient]);
}

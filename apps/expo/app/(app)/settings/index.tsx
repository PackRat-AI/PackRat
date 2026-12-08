import { use$ } from '@legendapp/state/react';
import { TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Text } from '@packrat/ui/src/text';
import { Toggle } from '@packrat/ui/src/toggle';
import { useQueryClient } from '@tanstack/react-query';
import * as Burnt from 'burnt';
import { appAlert } from 'expo-app/app/_layout';
import { Icon, type MaterialIconName } from 'expo-app/components/Icon';
import {
  localModelFileAvailableAtom,
  localModelProgressAtom,
  localModelStatusAtom,
} from 'expo-app/features/ai/atoms/aiModeAtoms';
import { LLAMA_MODEL_SIZE } from 'expo-app/features/ai/lib/constants';
import {
  cancelLocalModelDownload,
  deleteLocalModel,
  downloadLocalModel,
  isAppleIntelligenceAvailable,
} from 'expo-app/features/ai/lib/localModelManager';
import { DeleteAccountButton } from 'expo-app/features/auth/components/DeleteAccountButton';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { useSpeedUnit } from 'expo-app/features/auth/hooks/useSpeedUnit';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { useSeasonSuggestionsPrefs } from 'expo-app/features/packs/atoms/seasonSuggestionsAtoms';
import {
  PACKRAT_PRO_ENTITLEMENT,
  useEntitlement,
  useRestorePurchases,
} from 'expo-app/features/purchases';
import { FEATURE_ACCESS_QUERY_KEY } from 'expo-app/features/purchases/hooks/useFeatureAccess';
import {
  useTrailReportAlertsEnabled,
  useTrailReportNotificationsSetting,
} from 'expo-app/features/trail-conditions/hooks/useTrailReportAlerts';
import { useTripAlertsSetting } from 'expo-app/features/trips/hooks/useTripWeatherAlerts';
import { tripReminderSettingsStore } from 'expo-app/features/trips/store/tripReminders';
import { VoiceSettingsSection } from 'expo-app/features/voice-commands';
import { FEATURE_FLAGS_QUERY_KEY, useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import AsyncStorage from 'expo-app/lib/asyncStorage';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useNotificationsGranted } from 'expo-app/lib/permissions/usePermissionGranted';
import { testIds } from 'expo-app/lib/testIds';
import ImageCacheManager from 'expo-app/lib/utils/ImageCacheManager';
import { openPermissionSettings } from 'expo-app/lib/utils/openPermissionSettings';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useAtomValue } from 'jotai';
import { Linking, Platform, ScrollView, TouchableOpacity, View } from 'react-native';

export default function SettingsScreen() {
  const { colorScheme, colors } = useColorScheme();
  const { isAuthenticated } = useAuth();
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const modelStatus = useAtomValue(localModelStatusAtom);
  const progress = useAtomValue(localModelProgressAtom);
  const isDownloaded = useAtomValue(localModelFileAvailableAtom);

  const router = useRouter();
  const queryClient = useQueryClient();
  const { announcementSeen, setAnnouncementSeen, opened, setOpened } = useSeasonSuggestionsPrefs();
  const { unit: weightUnit, setWeightUnit } = useWeightUnit();
  const { unit: temperatureUnit, setTemperatureUnit } = useTemperatureUnit();
  const { unit: speedUnit, setSpeedUnit } = useSpeedUnit();
  const enableTripReminders = useFeatureFlag('enableTripReminders');
  const showsFeedSettings = useFeatureFlag('enableFeed') && isAuthenticated;
  const enableSafetyCheckIn = useFeatureFlag('enableSafetyCheckIn');
  const enableOfflineMaps = useFeatureFlag('enableOfflineMaps');
  const tripRemindersEnabled = use$(tripReminderSettingsStore.enabled);
  const showsTrailReportToggle = useTrailReportAlertsEnabled() && isAuthenticated;
  const trailReports = useTrailReportNotificationsSetting({ active: showsTrailReportToggle });
  // The toggle waits for the server's value rather than guessing one.
  const trailReportsLoaded = trailReports.enabled !== undefined;
  const tripWeatherAlerts = useTripAlertsSetting();
  const tripWeatherAlertsLoaded = tripWeatherAlerts.enabled !== undefined;
  const showsNotificationSettings =
    enableTripReminders || trailReportsLoaded || tripWeatherAlertsLoaded;
  const notifications = useNotificationsGranted(showsNotificationSettings);
  const notificationsBlocked = notifications.granted === false;

  const { isProMember } = useEntitlement();
  const { mutate: restorePurchases, isPending: isRestoring } = useRestorePurchases();

  const handleManageSubscription = () => {
    const url =
      Platform.OS === 'ios'
        ? 'https://apps.apple.com/account/subscriptions'
        : 'https://play.google.com/store/account/subscriptions';
    Linking.openURL(url);
  };

  const handleRestore = () => {
    restorePurchases(undefined, {
      onSuccess: (info) => {
        const isPro = !!info.entitlements.active[PACKRAT_PRO_ENTITLEMENT];
        Burnt.toast({
          title: isPro ? 'Pro access restored!' : 'No purchases found',
          preset: isPro ? 'done' : 'error',
        });
      },
      onError: () => {
        Burnt.toast({ title: 'Restore failed. Please try again.', preset: 'error' });
      },
    });
  };

  const isApple = isAppleIntelligenceAvailable();
  const isDownloading = modelStatus === 'downloading';
  const isPreparing = modelStatus === 'preparing' || modelStatus === 'checking';
  const isReady = modelStatus === 'ready';
  const isError = modelStatus === 'error';

  // Dev-only: bypasses the 5-min staleTime on both queries so an admin-panel
  // toggle shows up immediately instead of waiting for the next natural refetch.
  const handleRefreshFeatureFlags = async () => {
    try {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: FEATURE_FLAGS_QUERY_KEY }),
        queryClient.refetchQueries({ queryKey: FEATURE_ACCESS_QUERY_KEY }),
      ]);
      Burnt.toast({ title: 'Feature flags & entitlements refreshed', preset: 'done' });
    } catch {
      Burnt.toast({ title: 'Refresh failed', preset: 'error' });
    }
  };

  const handleClearAppData = () => {
    appAlert.current?.alert({
      title: 'Clear App Data',
      message:
        'This will delete the image cache and all locally stored preferences. You will stay logged in.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await Promise.all([ImageCacheManager.clearCache(), AsyncStorage.clear()]);
            Burnt.toast({ title: 'App data cleared', preset: 'done' });
          },
        },
      ],
    });
  };

  const handleDelete = () => {
    appAlert.current?.alert({
      title: t('ai.deleteModel'),
      message: 'This will remove the model from your device. You can re-download it later.',
      buttons: [
        { text: t('ai.cancel'), style: 'cancel' },
        {
          text: t('ai.deleteModel'),
          style: 'destructive',
          onPress: async () => {
            await deleteLocalModel();
            Burnt.toast({ title: 'Model deleted', preset: 'done' });
          },
        },
      ],
    });
  };

  const statusLabel = () => {
    if (isApple) return isReady ? t('ai.modelReady') : t('ai.modelPreparing');
    if (isDownloading) return 'Downloading';
    if (isPreparing) return t('ai.modelPreparing');
    if (isReady) return t('ai.modelReady');
    if (isError) return t('ai.modelError');
    if (isDownloaded) return 'Downloaded';
    return 'Not downloaded';
  };

  const iconName: MaterialIconName = isApple ? 'apple' : 'atom';

  return (
    <ScrollView
      // On Android the padding moves into the content so the large title can sit flush under the
      // top app bar and scroll up beneath it.
      className={Platform.OS === 'ios' ? 'flex-1 px-4 py-6' : 'flex-1'}
      contentContainerClassName={Platform.OS === 'ios' ? undefined : 'px-4 pb-6'}
      contentInsetAdjustmentBehavior="automatic"
      {...appBarScroll}
    >
      {/* The large title carries its own 16dp inset; cancel the content's px-4. */}
      <View className="-mx-4">
        <TopAppBarLargeTitle title={t('profile.settings')} />
      </View>
      <View className="gap-6">
        <StatusBar
          style={Platform.OS === 'ios' ? 'light' : colorScheme === 'dark' ? 'light' : 'dark'}
        />

        <View>
          <Text variant="subhead" className="mb-3">
            {t('settings.displayUnits')}
          </Text>
          <View className="rounded-xl border border-border bg-card">
            <View className="flex-row items-center justify-between p-4">
              <View className="flex-1">
                <Text className="font-medium">Weight</Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground">
                  {t('settings.weightSubtitle')}
                </Text>
              </View>
              <View className="w-28">
                <SegmentedControl
                  testID={testIds.settings.weightUnitControl}
                  values={['kg', 'lb']}
                  selectedIndex={weightUnit === 'kg' ? 0 : 1}
                  onIndexChange={(index) => setWeightUnit(index === 0 ? 'kg' : 'lb')}
                />
              </View>
            </View>
            <View className="h-px bg-border mx-4" />
            <View className="flex-row items-center justify-between p-4">
              <View className="flex-1">
                <Text className="font-medium">Temperature</Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground">
                  {t('settings.temperatureSubtitle')}
                </Text>
              </View>
              <View className="w-28">
                <SegmentedControl
                  testID={testIds.settings.temperatureUnitControl}
                  values={['°C', '°F']}
                  selectedIndex={temperatureUnit === 'C' ? 0 : 1}
                  onIndexChange={(index) => setTemperatureUnit(index === 0 ? 'C' : 'F')}
                />
              </View>
            </View>
            <View className="h-px bg-border mx-4" />
            <View className="flex-row items-center justify-between p-4">
              <View className="flex-1">
                <Text className="font-medium">Wind & Distance</Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                  {t('settings.windDistanceSubtitle')}
                </Text>
              </View>
              <View className="w-36">
                <SegmentedControl
                  testID={testIds.settings.speedUnitControl}
                  values={['km/h', 'mph']}
                  selectedIndex={speedUnit === 'kmh' ? 0 : 1}
                  onIndexChange={(index) => setSpeedUnit(index === 0 ? 'kmh' : 'mph')}
                />
              </View>
            </View>
          </View>
        </View>

        {enableSafetyCheckIn && (
          <View>
            <Text variant="subhead" className="mb-3">
              {t('safetyCheckIn.settings.section')}
            </Text>
            <TouchableOpacity
              className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-4"
              onPress={() => router.push('/emergency-contacts')}
              testID={testIds.safetyCheckIn.settingsRow}
            >
              <Icon name="shield-account-outline" size={22} color={colors.primary} />
              <View className="flex-1">
                <Text className="font-medium">{t('safetyCheckIn.contacts.title')}</Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                  {t('safetyCheckIn.settings.subtitle')}
                </Text>
              </View>
              <Icon name="chevron-right" size={20} color={colors.grey} />
            </TouchableOpacity>
          </View>
        )}

        <VoiceSettingsSection />
        {enableOfflineMaps && (
          <View>
            <Text variant="subhead" className="mb-3">
              {t('offlineMaps.title')}
            </Text>
            <TouchableOpacity
              className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-4"
              onPress={() => router.push('/offline-maps')}
              testID={testIds.offlineMaps.settingsRow}
            >
              <Icon name="map-outline" size={22} color={colors.primary} />
              <View className="flex-1">
                <Text className="font-medium">{t('offlineMaps.title')}</Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                  {t('offlineMaps.settingsSubtitle')}
                </Text>
              </View>
              <Icon name="chevron-right" size={20} color={colors.grey} />
            </TouchableOpacity>
          </View>
        )}

        {showsNotificationSettings && (
          <View>
            <Text variant="subhead" className="mb-3">
              {t('settings.notifications')}
            </Text>
            <View className="rounded-xl border border-border bg-card">
              {notificationsBlocked && (
                <View
                  className="flex-row items-center gap-4 p-4"
                  testID={testIds.settings.notificationsBlockedRow}
                >
                  <Icon name="bell-off-outline" size={20} color={colors.grey} />
                  <Text variant="callout" className="flex-1 text-muted-foreground" wrap>
                    {t('settings.notificationsBlocked')}
                  </Text>
                  <Button
                    variant="text"
                    onPress={() => void openPermissionSettings('notifications')}
                    testID={testIds.settings.notificationsOpenSettingsBtn}
                  >
                    <Text className="font-medium text-primary">
                      {t('permissions.openSettings')}
                    </Text>
                  </Button>
                </View>
              )}
              {enableTripReminders && (
                <View
                  className={`flex-row items-center justify-between gap-4 p-4${
                    notificationsBlocked ? ' border-t border-border' : ''
                  }`}
                >
                  <View className="flex-1">
                    <Text className="font-medium">{t('trips.reminders.title')}</Text>
                    <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                      {t('settings.tripRemindersSubtitle')}
                    </Text>
                  </View>
                  <Toggle
                    value={tripRemindersEnabled}
                    onValueChange={(on) => tripReminderSettingsStore.enabled.set(on)}
                    testID={testIds.settings.tripRemindersToggle}
                  />
                </View>
              )}
              {trailReportsLoaded && (
                <View
                  className={`flex-row items-center justify-between gap-4 p-4${
                    notificationsBlocked || enableTripReminders ? ' border-t border-border' : ''
                  }`}
                >
                  <View className="flex-1">
                    <Text className="font-medium">{t('settings.trailReports')}</Text>
                    <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                      {t('settings.trailReportsSubtitle')}
                    </Text>
                  </View>
                  <Toggle
                    value={trailReports.enabled === true}
                    onValueChange={trailReports.setEnabled}
                    testID={testIds.settings.trailReportNotificationsToggle}
                  />
                </View>
              )}
              {tripWeatherAlertsLoaded && (
                <View
                  className={`flex-row items-center justify-between gap-4 p-4${
                    notificationsBlocked || enableTripReminders || trailReportsLoaded
                      ? ' border-t border-border'
                      : ''
                  }`}
                >
                  <View className="flex-1">
                    <Text className="font-medium">{t('settings.tripWeatherAlerts')}</Text>
                    <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                      {t('settings.tripWeatherAlertsSubtitle')}
                    </Text>
                  </View>
                  <Toggle
                    value={tripWeatherAlerts.enabled === true}
                    onValueChange={tripWeatherAlerts.setEnabled}
                    testID={testIds.settings.tripWeatherAlertsToggle}
                  />
                </View>
              )}
            </View>
          </View>
        )}

        {showsFeedSettings && (
          <View>
            <Text variant="subhead" className="mb-3">
              {t('feed.feed')}
            </Text>
            <TouchableOpacity
              className="flex-row items-center gap-4 rounded-xl border border-border bg-card p-4"
              onPress={() => router.push('/feed/settings')}
              testID={testIds.feed.settingsEntry}
            >
              <View className="flex-1">
                <Text className="font-medium">{t('feed.feedAndSharing')}</Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                  {t('feed.feedAndSharingBody')}
                </Text>
              </View>
              <Icon name="chevron-right" size={20} color={colors.grey} />
            </TouchableOpacity>
          </View>
        )}

        <View>
          <Text variant="subhead" className="mb-3">
            Subscription
          </Text>
          <View className="rounded-xl border border-border bg-card">
            {/* Plan status row */}
            <View className="flex-row items-center gap-3 p-4">
              <View
                className="h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: isProMember ? '#f59e0b20' : '#6b728020' }}
              >
                <Icon
                  name={isProMember ? 'crown' : 'crown-outline'}
                  size={22}
                  color={isProMember ? '#f59e0b' : colors.grey}
                />
              </View>
              <View className="flex-1">
                <Text className="font-semibold">{isProMember ? 'PackRat Pro' : 'Free Plan'}</Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground">
                  {isProMember
                    ? 'Full access to all Pro features'
                    : 'Upgrade to unlock Pro features'}
                </Text>
              </View>
            </View>

            <View className="h-px bg-border mx-4" />

            {/* Primary action */}
            {isProMember ? (
              <TouchableOpacity
                className="flex-row items-center justify-between p-4"
                onPress={handleManageSubscription}
                testID={testIds.settings.manageSubscriptionBtn}
              >
                <Text className="font-medium" textColor={colors.primary}>
                  Manage Subscription
                </Text>
                <Icon name="chevron-right" size={20} color={colors.grey} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                className="flex-row items-center justify-between p-4"
                onPress={() => router.push('/paywall')}
                testID={testIds.settings.upgradeToProBtn}
              >
                <Text className="font-medium" textColor={colors.primary}>
                  Upgrade to Pro
                </Text>
                <Icon name="chevron-right" size={20} color={colors.grey} />
              </TouchableOpacity>
            )}

            {/* Restore is sign-in only: it writes the recovered entitlement to
                whichever identity is current, and for a guest that is an
                anonymous id they may never return to. Matches Swift. */}
            {isAuthenticated && (
              <>
                <View className="h-px bg-border mx-4" />
                <TouchableOpacity
                  className="flex-row items-center justify-between p-4"
                  onPress={handleRestore}
                  disabled={isRestoring}
                  testID={testIds.settings.restorePurchasesBtn}
                >
                  <Text className="font-medium text-muted-foreground">
                    {isRestoring ? 'Restoring…' : 'Restore Purchases'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>

        <View>
          <Text variant="subhead" className="mb-3">
            {t('ai.modelManagement')}
          </Text>
          <View className="rounded-xl border border-border bg-card p-4">
            <View className="flex-row items-start gap-3">
              <View
                className="mt-0.5 h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: isApple ? '#a855f720' : '#6366f120' }}
              >
                <Icon name={iconName} size={22} color={isApple ? '#a855f7' : '#6366f1'} />
              </View>
              <View className="flex-1">
                <Text className="font-semibold">
                  {isApple ? t('ai.appleFoundationModel') : t('ai.llamaModel')}
                </Text>
                <Text variant="footnote" className="mt-0.5 text-muted-foreground">
                  {isApple
                    ? 'Built into iOS 26+ · no download required'
                    : `qwen2.5-3b-instruct-q3_k_m.gguf · ${LLAMA_MODEL_SIZE}`}
                </Text>

                {/* Status + action row */}
                <View className="mt-2 flex-row items-center justify-between">
                  <View className="flex-row items-center gap-1.5">
                    {(isDownloading || isPreparing) && (
                      <ActivityIndicator size="small" color={colors.primary} />
                    )}
                    <Text variant="footnote" color="tertiary">
                      {statusLabel()}
                    </Text>
                  </View>

                  {!isApple && (
                    <>
                      {isDownloading && (
                        <View className="flex-row items-center gap-3">
                          <Text variant="footnote" className="font-medium" color="tertiary">
                            {progress}%
                          </Text>
                          <TouchableOpacity onPress={cancelLocalModelDownload}>
                            <Text variant="footnote" className="font-medium text-destructive">
                              {t('ai.cancel')}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                      {(!isDownloaded || isError) && !isDownloading && !isPreparing && (
                        <TouchableOpacity onPress={() => downloadLocalModel(isAuthenticated)}>
                          <Text
                            variant="footnote"
                            className="font-medium"
                            textColor={colors.primary}
                          >
                            Download
                          </Text>
                        </TouchableOpacity>
                      )}
                      {isDownloaded && !isDownloading && !isPreparing && (
                        <TouchableOpacity onPress={handleDelete}>
                          <Text variant="footnote" className="font-medium text-destructive">
                            {t('ai.deleteModel')}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </View>
              </View>
            </View>
          </View>
        </View>

        {isAuthenticated && (
          <View>
            <Text variant="subhead" className="mb-4">
              {t('profile.dangerZone')}
            </Text>
            <DeleteAccountButton />
          </View>
        )}

        {__DEV__ && (
          <View>
            <Text variant="subhead" className="mb-3">
              Developer
            </Text>
            <View className="rounded-xl border border-border bg-card">
              <TouchableOpacity
                className="flex-row items-center gap-3 p-4"
                onPress={handleClearAppData}
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-orange-500/10">
                  <Icon name="delete-sweep" size={22} color="#f97316" />
                </View>
                <View className="flex-1">
                  <Text className="font-medium">Clear App Data</Text>
                  <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                    Wipes image cache and stored preferences
                  </Text>
                </View>
                <Icon name="chevron-right" size={20} color={colors.grey} />
              </TouchableOpacity>
              <View className="h-px bg-border mx-4" />
              <TouchableOpacity
                className="flex-row items-center gap-3 p-4"
                onPress={() => {
                  setAnnouncementSeen(false);
                  setOpened(false);
                  router.dismissAll();
                  router.navigate('/');
                }}
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                  <Icon name="leaf" size={22} color={colors.primary} />
                </View>
                <View className="flex-1">
                  <Text className="font-medium" wrap>
                    Reset Season Suggestions State
                  </Text>
                  <Text variant="footnote" className="mt-0.5 text-muted-foreground">
                    {`seen: ${announcementSeen} · opened: ${opened}`}
                  </Text>
                </View>
              </TouchableOpacity>
              <View className="h-px bg-border mx-4" />
              <TouchableOpacity
                className="flex-row items-center gap-3 p-4"
                onPress={handleRefreshFeatureFlags}
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10">
                  <Icon name="refresh" size={22} color="#3b82f6" />
                </View>
                <View className="flex-1">
                  <Text className="font-medium">Refresh Feature Flags</Text>
                  <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                    Fetches flags & entitlements now, bypassing the 5-min cache
                  </Text>
                </View>
              </TouchableOpacity>
              <View className="h-px bg-border mx-4" />
              <TouchableOpacity
                className="flex-row items-center gap-3 p-4"
                onPress={() => router.navigate('/dev/gated-feature')}
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10">
                  <Icon name="lock-outline" size={22} color="#f59e0b" />
                </View>
                <View className="flex-1">
                  <Text className="font-medium">Gated Feature</Text>
                  <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                    A stub feature behind the early-access gate, for testing the paywall
                  </Text>
                </View>
              </TouchableOpacity>
              <View className="h-px bg-border mx-4" />
              <TouchableOpacity
                className="flex-row items-center gap-3 p-4"
                onPress={() => router.navigate('/dev/paywall-state')}
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-purple-500/10">
                  <Icon name="information-outline" size={22} color="#a855f7" />
                </View>
                <View className="flex-1">
                  <Text className="font-medium">Paywall State</Text>
                  <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                    Inspect customerInfo & feature-access config live
                  </Text>
                </View>
                <Icon name="chevron-right" size={20} color={colors.grey} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
      {Constants.expoConfig && (
        <Text variant="footnote" className="self-center mt-8" color="tertiary">
          {Constants.expoConfig.name} v{Constants.expoConfig.version}
        </Text>
      )}
    </ScrollView>
  );
}

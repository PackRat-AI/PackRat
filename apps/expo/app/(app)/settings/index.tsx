import { use$ } from '@legendapp/state/react';
import { showAlert } from '@packrat/ui/src/alert-host';
import { TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { useQueryClient } from '@tanstack/react-query';
import {
  LinearProgress,
  ListRow,
  RowChevron,
  SectionHeader,
  SwitchRow,
} from 'expo-app/components/md3';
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
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { useSpeedUnit } from 'expo-app/features/auth/hooks/useSpeedUnit';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { openReauthPrompt } from 'expo-app/features/auth/lib/session';
import { useNotificationPermission } from 'expo-app/features/notifications/hooks/useNotificationPermission';
import { useSeasonSuggestionsPrefs } from 'expo-app/features/packs/atoms/seasonSuggestionsAtoms';
import {
  PACKRAT_PRO_ENTITLEMENT,
  useEntitlement,
  useRestorePurchases,
} from 'expo-app/features/purchases';
import { FEATURE_ACCESS_QUERY_KEY } from 'expo-app/features/purchases/hooks/useFeatureAccess';
import { useSyncStatus } from 'expo-app/features/settings/hooks/useSyncStatus';
import { resetPreferences } from 'expo-app/features/settings/lib/resetPreferences';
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
import { testIds } from 'expo-app/lib/testIds';
import ImageCacheManager from 'expo-app/lib/utils/ImageCacheManager';
import type { SyncStatus } from 'expo-app/lib/utils/syncStatus';
import Constants from 'expo-constants';
import { usePathname, useRouter } from 'expo-router';
import { useAtomValue } from 'jotai';
import { useRef } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Notify = (message: string) => void;

/**
 * Settings: one scrolling list of sections, ordered from what a hiker checks most to what they
 * rarely touch. Switches apply at once; rows with more to choose open their own screen.
 */
export default function SettingsScreen() {
  const snackbarRef = useRef<SnackbarHandle>(null);
  const insets = useSafeAreaInsets();
  const notify: Notify = (message) => void snackbarRef.current?.show({ message });
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();

  return (
    <>
      <ScrollView
        {...appBarScroll}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        <TopAppBarLargeTitle title={t('profile.settings')} />
        <SubscriptionSection notify={notify} />
        <SyncSection notify={notify} />
        <UnitsSection />
        <NotificationsSection />
        <SafetySection />
        <VoiceSettingsSection />
        <OfflineMapsSection />
        <CommunitySection />
        <OnDeviceAISection notify={notify} />
        <AdvancedSection notify={notify} />
        <AboutSection />
        {__DEV__ ? <DeveloperSection notify={notify} /> : null}
      </ScrollView>
      <Snackbar ref={snackbarRef} testID={testIds.settings.snackbar} bottomOffset={insets.bottom} />
    </>
  );
}

function SubscriptionSection({ notify }: { notify: Notify }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { isProMember } = useEntitlement();
  const { mutate: restorePurchases, isPending: isRestoring } = useRestorePurchases();

  const handleManage = () => {
    const url =
      Platform.OS === 'ios'
        ? 'https://apps.apple.com/account/subscriptions'
        : 'https://play.google.com/store/account/subscriptions';
    void Linking.openURL(url);
  };

  const handleRestore = () => {
    restorePurchases(undefined, {
      onSuccess: (info) => {
        const isPro = !!info.entitlements.active[PACKRAT_PRO_ENTITLEMENT];
        notify(isPro ? t('settings.restoredPro') : t('settings.nothingToRestore'));
      },
      onError: () => notify(t('settings.restoreFailed')),
    });
  };

  return (
    <View>
      <SectionHeader title={t('settings.subscription')} />
      <ListRow
        icon={isProMember ? 'crown' : 'crown-outline'}
        title={t('settings.plan')}
        supporting={isProMember ? t('settings.planPro') : t('settings.planFree')}
        testID={testIds.settings.planRow}
        trailing={
          isProMember ? (
            <Button
              variant="outlined"
              label={t('settings.manage')}
              onPress={handleManage}
              testID={testIds.settings.manageSubscriptionBtn}
            />
          ) : (
            <Button
              variant="filled"
              label={t('settings.upgrade')}
              onPress={() => router.push('/paywall')}
              testID={testIds.settings.upgradeToProBtn}
            />
          )
        }
      />
      {/* Restore is sign-in only: it writes the recovered entitlement to whichever identity is
          current, and for a guest that is an anonymous id they may never return to. */}
      {isAuthenticated ? (
        <ListRow
          icon="restore"
          title={isRestoring ? t('settings.restoring') : t('settings.restorePurchases')}
          disabled={isRestoring}
          onPress={handleRestore}
          testID={testIds.settings.restorePurchasesBtn}
          trailing={isRestoring ? <ActivityIndicator /> : null}
        />
      ) : null}
    </View>
  );
}

const SYNC_ICON: Record<SyncStatus, string> = Object.freeze({
  upToDate: 'cloud-check-outline',
  saving: 'cloud-upload-outline',
  offline: 'cloud-off-outline',
  deviceOnly: 'cellphone',
  signInNeeded: 'account-alert-outline',
} as const);

/** "3:42 PM" in the hiker's locale. */
function formatSyncTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function SyncSection({ notify }: { notify: Notify }) {
  const { t } = useTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const { status, canSync, isSyncingNow, lastSyncedAt, syncNow } = useSyncStatus();

  const runSyncNow = async () => {
    const result = await syncNow();
    if (result === 'failed') notify(t('settings.syncFailed'));
  };

  const copy = (() => {
    switch (status) {
      case 'upToDate':
        return {
          title: t('settings.syncUpToDate'),
          body:
            lastSyncedAt == null
              ? t('settings.syncUpToDateBody')
              : t('settings.syncUpToDateAtBody', { time: formatSyncTime(lastSyncedAt) }),
        };
      case 'saving':
        return { title: t('settings.syncSaving'), body: t('settings.syncSavingBody') };
      case 'offline':
        return { title: t('settings.syncOffline'), body: t('settings.syncOfflineBody') };
      case 'deviceOnly':
        return { title: t('settings.syncDeviceOnly'), body: t('settings.syncDeviceOnlyBody') };
      case 'signInNeeded':
        return { title: t('settings.syncSignInNeeded'), body: t('settings.syncSignInNeededBody') };
    }
  })();

  const action = (() => {
    if (status === 'deviceOnly') {
      return (
        <Button
          variant="text"
          label={t('profile.createAccount')}
          testID={testIds.settings.syncSignInBtn}
          onPress={() => router.push({ pathname: '/auth', params: { redirectTo: pathname } })}
        />
      );
    }
    if (status === 'signInNeeded') {
      return (
        <Button
          variant="text"
          label={t('settings.signIn')}
          testID={testIds.settings.syncSignInBtn}
          onPress={openReauthPrompt}
        />
      );
    }
    if (isSyncingNow) return <ActivityIndicator />;
    return (
      <Button
        variant="text"
        label={t('settings.syncNow')}
        disabled={!canSync}
        testID={testIds.settings.syncNowBtn}
        onPress={() => void runSyncNow()}
      />
    );
  })();

  return (
    <View>
      <SectionHeader title={t('settings.sync')} />
      <ListRow
        icon={SYNC_ICON[status]}
        title={copy.title}
        supporting={copy.body}
        testID={testIds.settings.syncStatusRow}
        trailing={action}
      />
    </View>
  );
}

function UnitsSection() {
  const { t } = useTranslation();
  const { unit: weightUnit, setWeightUnit } = useWeightUnit();
  const { unit: temperatureUnit, setTemperatureUnit } = useTemperatureUnit();
  const { unit: speedUnit, setSpeedUnit } = useSpeedUnit();

  return (
    <View>
      <SectionHeader title={t('settings.units')} />
      <ListRow
        icon="weight"
        title={t('settings.weight')}
        supporting={t('settings.weightSubtitle')}
        trailing={
          <View className="w-28">
            <SegmentedControl
              testID={testIds.settings.weightUnitControl}
              values={['kg', 'lb']}
              selectedIndex={weightUnit === 'kg' ? 0 : 1}
              onIndexChange={(index) => setWeightUnit(index === 0 ? 'kg' : 'lb')}
            />
          </View>
        }
      />
      <ListRow
        icon="thermometer"
        title={t('settings.temperature')}
        supporting={t('settings.temperatureSubtitle')}
        trailing={
          <View className="w-28">
            <SegmentedControl
              testID={testIds.settings.temperatureUnitControl}
              values={['°C', '°F']}
              selectedIndex={temperatureUnit === 'C' ? 0 : 1}
              onIndexChange={(index) => setTemperatureUnit(index === 0 ? 'C' : 'F')}
            />
          </View>
        }
      />
      <ListRow
        icon="weather-windy"
        title={t('settings.windDistance')}
        supporting={t('settings.windDistanceSubtitle')}
        trailing={
          <View className="w-28">
            <SegmentedControl
              testID={testIds.settings.speedUnitControl}
              values={['km', 'mi']}
              selectedIndex={speedUnit === 'kmh' ? 0 : 1}
              onIndexChange={(index) => setSpeedUnit(index === 0 ? 'kmh' : 'mph')}
            />
          </View>
        }
      />
    </View>
  );
}

function NotificationsSection() {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const permission = useNotificationPermission();
  const enableTripReminders = useFeatureFlag('enableTripReminders');
  const tripRemindersEnabled = use$(tripReminderSettingsStore.enabled);
  const showsTrailReportToggle = useTrailReportAlertsEnabled() && isAuthenticated;
  const trailReports = useTrailReportNotificationsSetting({ active: showsTrailReportToggle });
  // The switches wait for the server's value rather than guessing one.
  const trailReportsLoaded = trailReports.enabled !== undefined;
  const tripWeatherAlerts = useTripAlertsSetting();
  const tripWeatherAlertsLoaded = tripWeatherAlerts.enabled !== undefined;

  const granted = permission.granted === true;
  // Blocked: the phone has said no and won't ask again, so only its settings can turn them on.
  const blocked = permission.granted === false && !permission.canAsk;

  const setPush = (on: boolean) => {
    if (on && permission.canAsk) {
      void permission.ask();
      return;
    }
    // Only the phone can turn notifications off, so switching off goes to its settings.
    permission.openSettings();
  };

  return (
    <View>
      <SectionHeader title={t('settings.notifications')} />
      {blocked ? (
        <ListRow
          icon="bell-off-outline"
          title={t('settings.pushNotifications')}
          supporting={t('settings.notificationsBlocked')}
          testID={testIds.settings.notificationsBlockedRow}
          trailing={
            <Button
              variant="text"
              label={t('permissions.openSettings')}
              onPress={permission.openSettings}
              testID={testIds.settings.notificationsOpenSettingsBtn}
            />
          }
        />
      ) : (
        <SwitchRow
          icon="bell-outline"
          title={t('settings.pushNotifications')}
          supporting={
            granted ? t('settings.pushNotificationsOn') : t('settings.pushNotificationsOff')
          }
          value={granted}
          onValueChange={setPush}
          testID={testIds.settings.notificationsToggle}
        />
      )}
      {enableTripReminders ? (
        <SwitchRow
          icon="bag-personal-outline"
          title={t('trips.reminders.title')}
          supporting={t('settings.tripRemindersSubtitle')}
          value={tripRemindersEnabled}
          disabled={!granted}
          onValueChange={(on) => tripReminderSettingsStore.enabled.set(on)}
          testID={testIds.settings.tripRemindersToggle}
        />
      ) : null}
      {trailReportsLoaded ? (
        <SwitchRow
          icon="map-marker-alert-outline"
          title={t('settings.trailReports')}
          supporting={t('settings.trailReportsSubtitle')}
          value={trailReports.enabled === true}
          disabled={!granted}
          onValueChange={trailReports.setEnabled}
          testID={testIds.settings.trailReportNotificationsToggle}
        />
      ) : null}
      {tripWeatherAlertsLoaded ? (
        <SwitchRow
          icon="weather-lightning-rainy"
          title={t('settings.tripWeatherAlerts')}
          supporting={t('settings.tripWeatherAlertsSubtitle')}
          value={tripWeatherAlerts.enabled === true}
          disabled={!granted}
          onValueChange={tripWeatherAlerts.setEnabled}
          testID={testIds.settings.tripWeatherAlertsToggle}
        />
      ) : null}
    </View>
  );
}

function SafetySection() {
  const { t } = useTranslation();
  const router = useRouter();
  const enableSafetyCheckIn = useFeatureFlag('enableSafetyCheckIn');
  if (!enableSafetyCheckIn) return null;
  return (
    <View>
      <SectionHeader title={t('settings.safety')} />
      <ListRow
        icon="shield-account-outline"
        title={t('safetyCheckIn.contacts.title')}
        supporting={t('safetyCheckIn.settings.subtitle')}
        onPress={() => router.push('/emergency-contacts')}
        testID={testIds.safetyCheckIn.settingsRow}
        trailing={<RowChevron />}
      />
    </View>
  );
}

function OfflineMapsSection() {
  const { t } = useTranslation();
  const router = useRouter();
  const enableOfflineMaps = useFeatureFlag('enableOfflineMaps');
  if (!enableOfflineMaps) return null;
  return (
    <View>
      <SectionHeader title={t('settings.offlineMaps')} />
      <ListRow
        icon="map-outline"
        title={t('offlineMaps.title')}
        supporting={t('offlineMaps.settingsSubtitle')}
        onPress={() => router.push('/offline-maps')}
        testID={testIds.offlineMaps.settingsRow}
        trailing={<RowChevron />}
      />
    </View>
  );
}

function CommunitySection() {
  const { t } = useTranslation();
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const enableFeed = useFeatureFlag('enableFeed');
  if (!enableFeed || !isAuthenticated) return null;
  return (
    <View>
      <SectionHeader title={t('settings.community')} />
      <ListRow
        icon="account-group-outline"
        title={t('feed.feedAndSharing')}
        supporting={t('feed.feedAndSharingBody')}
        onPress={() => router.push('/feed/settings')}
        testID={testIds.feed.settingsEntry}
        trailing={<RowChevron />}
      />
      <ListRow
        icon="hand-back-left-outline"
        title={t('feed.blockedPeople')}
        supporting={t('settings.blockedPeopleSubtitle')}
        onPress={() => router.push('/feed/blocked')}
        testID={testIds.settings.blockedPeopleRow}
        trailing={<RowChevron />}
      />
    </View>
  );
}

function OnDeviceAISection({ notify }: { notify: Notify }) {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const { colors } = useColorScheme();
  const enableLocalAI = useFeatureFlag('enableLocalAI');
  const modelStatus = useAtomValue(localModelStatusAtom);
  const progress = useAtomValue(localModelProgressAtom);
  const isDownloaded = useAtomValue(localModelFileAvailableAtom);
  if (!enableLocalAI) return null;

  const isApple = isAppleIntelligenceAvailable();
  const isDownloading = modelStatus === 'downloading';
  const isPreparing = modelStatus === 'preparing' || modelStatus === 'checking';
  const isError = modelStatus === 'error';
  const size = LLAMA_MODEL_SIZE.replace('~', '');

  const supporting = (() => {
    if (isApple) return t('settings.modelBuiltIn');
    if (isDownloading) return t('settings.modelDownloading', { progress });
    if (isPreparing) return t('settings.modelPreparing');
    if (isError) return t('settings.modelError');
    if (isDownloaded) return t('settings.modelReady', { size });
    return t('settings.modelNotDownloaded', { size });
  })();

  const confirmDelete = () =>
    showAlert({
      title: t('settings.deleteModelTitle'),
      message: t('settings.deleteModelMessage', { size }),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.deleteModel'),
          style: 'destructive',
          onPress: async () => {
            await deleteLocalModel();
            notify(t('settings.modelDeleted'));
          },
        },
      ],
    });

  const trailing = (() => {
    if (isApple) return null;
    if (isPreparing) return <ActivityIndicator color={colors.primary} />;
    if (isDownloading) {
      return (
        <Button
          variant="text"
          label={t('settings.cancelDownload')}
          onPress={cancelLocalModelDownload}
          testID={testIds.settings.modelCancelBtn}
        />
      );
    }
    if (isDownloaded && !isError) {
      return (
        <Button
          variant="text"
          label={t('settings.deleteModel')}
          onPress={confirmDelete}
          testID={testIds.settings.modelDeleteBtn}
        />
      );
    }
    return (
      <Button
        variant="text"
        label={t('settings.download')}
        onPress={() => void downloadLocalModel(isAuthenticated)}
        testID={testIds.settings.modelDownloadBtn}
      />
    );
  })();

  return (
    <View testID={testIds.settings.aiModelsSection}>
      <SectionHeader title={t('settings.onDeviceAI')} />
      <ListRow
        icon={isApple ? 'apple' : 'creation-outline'}
        title={isApple ? t('ai.appleFoundationModel') : t('ai.llamaModel')}
        supporting={supporting}
        trailing={trailing}
      />
      {isDownloading ? (
        <View className="px-4 pb-2">
          <LinearProgress value={progress} />
        </View>
      ) : null}
    </View>
  );
}

function AdvancedSection({ notify }: { notify: Notify }) {
  const { t } = useTranslation();
  const confirmReset = () =>
    showAlert({
      title: t('settings.resetPreferencesTitle'),
      message: t('settings.resetPreferencesMessage'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.reset'),
          style: 'destructive',
          onPress: () => {
            resetPreferences();
            notify(t('settings.preferencesReset'));
          },
        },
      ],
    });
  return (
    <View>
      <SectionHeader title={t('settings.advanced')} />
      <ListRow
        icon="restore-alert"
        title={t('settings.resetPreferences')}
        supporting={t('settings.resetPreferencesSubtitle')}
        tone="error"
        onPress={confirmReset}
        testID={testIds.settings.resetPreferencesBtn}
      />
    </View>
  );
}

function AboutSection() {
  const { t } = useTranslation();
  const config = Constants.expoConfig;
  return (
    <View>
      <SectionHeader title={t('settings.about')} />
      <ListRow
        icon="information-outline"
        title={config?.name ?? 'PackRat'}
        supporting={config?.version ? t('settings.version', { version: config.version }) : null}
        testID={testIds.settings.aboutRow}
      />
    </View>
  );
}

/** Development builds only: tools for testing flags, the paywall and local state. */
function DeveloperSection({ notify }: { notify: Notify }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { announcementSeen, setAnnouncementSeen, opened, setOpened } = useSeasonSuggestionsPrefs();

  // Bypasses the 5-min staleTime on both queries so an admin-panel toggle shows up immediately.
  const handleRefreshFeatureFlags = async () => {
    try {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: FEATURE_FLAGS_QUERY_KEY }),
        queryClient.refetchQueries({ queryKey: FEATURE_ACCESS_QUERY_KEY }),
      ]);
      notify('Feature flags and entitlements refreshed.');
    } catch {
      notify('Refresh failed.');
    }
  };

  const handleClearAppData = () =>
    showAlert({
      title: 'Clear app data?',
      message: 'Deletes the image cache and every locally stored preference. You stay signed in.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await Promise.all([ImageCacheManager.clearCache(), AsyncStorage.clear()]);
            notify('App data cleared.');
          },
        },
      ],
    });

  return (
    <View>
      <SectionHeader title="Developer" />
      <ListRow
        icon="delete-sweep-outline"
        title="Clear app data"
        supporting="Wipes the image cache and stored preferences."
        onPress={handleClearAppData}
      />
      <ListRow
        icon="leaf"
        title="Reset season suggestions"
        supporting={`seen: ${announcementSeen} · opened: ${opened}`}
        onPress={() => {
          setAnnouncementSeen(false);
          setOpened(false);
          router.dismissAll();
          router.navigate('/');
        }}
      />
      <ListRow
        icon="refresh"
        title="Refresh feature flags"
        supporting="Fetches flags and entitlements now, skipping the 5-minute cache."
        onPress={() => void handleRefreshFeatureFlags()}
      />
      <ListRow
        icon="lock-outline"
        title="Gated feature"
        supporting="A stub feature behind the early-access gate, for testing the paywall."
        onPress={() => router.navigate('/dev/gated-feature')}
        trailing={<RowChevron />}
      />
      <ListRow
        icon="information-outline"
        title="Paywall state"
        supporting="Inspect customer info and the feature-access config live."
        onPress={() => router.navigate('/dev/paywall-state')}
        trailing={<RowChevron />}
      />
    </View>
  );
}

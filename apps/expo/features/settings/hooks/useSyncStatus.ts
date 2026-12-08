import { use$ } from '@legendapp/state/react';
import * as Sentry from '@sentry/react-native';
import { isAuthed, sessionExpired } from 'expo-app/features/auth/store';
import { useConnectivity } from 'expo-app/features/purchases/hooks/useConnectivity';
import { ACCOUNT_SYNC_STATES, hasUnsyncedChanges } from 'expo-app/lib/hasUnsyncedChanges';
import { canSyncNow, resolveSyncStatus, type SyncStatus } from 'expo-app/lib/utils/syncStatus';
import { useCallback, useEffect, useState } from 'react';

/** Pending changes are not observable, so they are re-read on this beat while Settings is open. */
const PENDING_POLL_MS = 2000;

/**
 * Settings › Sync: whether the hiker's packs and trips are in their account, and Sync now, which
 * saves and fetches every account store straight away.
 */
export function useSyncStatus(): {
  status: SyncStatus;
  canSync: boolean;
  isSyncingNow: boolean;
  syncNow: () => Promise<void>;
} {
  const isAuthenticated = use$(isAuthed);
  const isSignInExpired = use$(sessionExpired);
  const connectivity = useConnectivity();
  const isSetting = use$(() =>
    ACCOUNT_SYNC_STATES.some(
      (state) => state.isSetting.get() === true || (state.numPendingSets.get() ?? 0) > 0,
    ),
  );
  const [hasPending, setHasPending] = useState(hasUnsyncedChanges);
  const [isSyncingNow, setIsSyncingNow] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setHasPending(hasUnsyncedChanges()), PENDING_POLL_MS);
    return () => clearInterval(id);
  }, []);

  const status = resolveSyncStatus({
    isAuthenticated,
    isSignInExpired,
    isOnline: connectivity === 'unknown' ? null : connectivity === 'online',
    hasPendingChanges: hasPending,
    isSyncing: isSetting || isSyncingNow,
  });

  const syncNow = useCallback(async () => {
    setIsSyncingNow(true);
    Sentry.addBreadcrumb({ category: 'sync', message: 'Sync now from Settings', level: 'info' });
    try {
      await Promise.all(ACCOUNT_SYNC_STATES.map((state) => state.sync()));
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'settings', action: 'syncNow' } });
    } finally {
      setHasPending(hasUnsyncedChanges());
      setIsSyncingNow(false);
    }
  }, []);

  return { status, canSync: canSyncNow(status) && !isSyncingNow, isSyncingNow, syncNow };
}

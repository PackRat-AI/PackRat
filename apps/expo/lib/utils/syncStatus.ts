/**
 * Where the hiker's packs and trips stand against their account, as Settings › Sync names it.
 *
 * - `deviceOnly`: a guest; there is no account to save to.
 * - `signInNeeded`: the sign-in lapsed, so changes wait on this device until they sign in again.
 * - `saving`: changes are on their way to the account.
 * - `offline`: no connection; changes wait on this device.
 * - `upToDate`: everything on this device is in the account.
 */
export type SyncStatus = 'deviceOnly' | 'signInNeeded' | 'saving' | 'offline' | 'upToDate';

export function resolveSyncStatus({
  isAuthenticated,
  isSignInExpired,
  isOnline,
  hasPendingChanges,
  isSyncing,
}: {
  isAuthenticated: boolean;
  isSignInExpired: boolean;
  /** `null` while connectivity is still unknown, which is treated as online. */
  isOnline: boolean | null;
  hasPendingChanges: boolean;
  isSyncing: boolean;
}): SyncStatus {
  if (!isAuthenticated) return 'deviceOnly';
  if (isSignInExpired) return 'signInNeeded';
  if (isOnline === false) return 'offline';
  if (isSyncing || hasPendingChanges) return 'saving';
  return 'upToDate';
}

/** Sync now only does something with an account, a sign-in and a connection. */
export function canSyncNow(status: SyncStatus): boolean {
  return status === 'saving' || status === 'upToDate';
}

/** The parts of a Legend sync state that say whether a fetch or save is still running. */
export interface SyncActivity {
  isGetting?: boolean;
  isSetting?: boolean;
  numPendingGets?: number;
  numPendingSets?: number;
}

/**
 * True once no store is fetching or saving. Legend's `sync()` resolves as soon as it has started
 * the fetch, not when it lands, so Sync now waits on this instead.
 */
export function isSyncSettled(states: readonly SyncActivity[]): boolean {
  return states.every(
    (state) =>
      state.isGetting !== true &&
      state.isSetting !== true &&
      (state.numPendingGets ?? 0) <= 0 &&
      (state.numPendingSets ?? 0) <= 0,
  );
}

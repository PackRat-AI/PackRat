import { showAlert } from '@packrat/ui/src/alert-host';
import * as Sentry from '@sentry/react-native';
import { setAuthMethod } from 'expo-app/features/auth/lib/session';
import { canSync, userStore } from 'expo-app/features/auth/store';
import {
  GUEST_OWNER,
  hasLocalContent,
  hasVault,
  type LocalOwner,
  resolveLocalOwner,
  restoreVault,
  stashActivePartition,
} from 'expo-app/features/auth/utils/accountPartitions';
import type { AuthMethod } from 'expo-app/features/auth/utils/sessionHealth';
import type { User } from 'expo-app/features/profile/types';
import AsyncStorage from 'expo-app/lib/asyncStorage';
import Storage from 'expo-app/lib/expoSqliteKvStore';
import { t } from 'expo-app/lib/i18n';
import * as Updates from 'expo-app/lib/updates';
import { DevSettings } from 'react-native';

/** React Query's persisted cache holds per-account answers (feature access); it never crosses. */
const QUERY_CACHE_KEY = 'packrat.reactQueryCache.v1';

let justSignedUp = false;

/** A sign-up in this run makes the next sign-in a brand-new account, whatever its timestamps say. */
export function markJustSignedUp(): void {
  justSignedUp = true;
}

export function consumeJustSignedUp(): boolean {
  const value = justSignedUp;
  justSignedUp = false;
  return value;
}

export function currentLocalOwner(): LocalOwner {
  return resolveLocalOwner({
    cachedUserId: userStore.peek()?.id,
    hasContent: hasLocalContent(Storage),
  });
}

export function accountHasDormantData(userId: string): boolean {
  return hasVault({ store: Storage, owner: userId });
}

/**
 * Restarts the JS runtime so every store re-reads the partition now in place. Legend State reads a
 * table once and keeps it in memory, so a partition swap without a reload would show (and could
 * write back) the previous owner's rows.
 */
export async function reloadApp(): Promise<void> {
  try {
    await Updates.reloadAsync();
  } catch (error) {
    // expo-updates refuses to reload a development build; the dev menu reload does the same job.
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Updates.reloadAsync unavailable; using DevSettings.reload',
      level: 'info',
      data: { error: String(error) },
    });
    DevSettings.reload();
  }
}

/**
 * Puts the data now on the device aside for `fromOwner` (or, with `mergeIntoTarget`, folds it into
 * the target's restored data), brings back whatever `user` left here before, records the new
 * owner, and reloads. Sync is already paused for the outgoing data: either it belongs to a guest
 * or to an account whose sign-in lapsed.
 */
export async function switchAccount({
  fromOwner,
  user,
  method,
  mergeIntoTarget = false,
}: {
  fromOwner: string;
  user: User;
  method: AuthMethod;
  mergeIntoTarget?: boolean;
}): Promise<void> {
  Sentry.addBreadcrumb({
    category: 'auth',
    message: 'Switching local data partition',
    level: 'info',
    data: { fromGuest: fromOwner === GUEST_OWNER, mergeIntoTarget, canSync: canSync.peek() },
  });
  try {
    if (!mergeIntoTarget) stashActivePartition({ store: Storage, owner: fromOwner });
    restoreVault({ store: Storage, owner: user.id, merge: mergeIntoTarget });
    // Legend State persists the account record as plain JSON under `user`; seeding it means the
    // relaunch opens signed in, offline or not, instead of waiting on the network.
    if (Storage.getItemSync('user') === null) Storage.setItemSync('user', JSON.stringify(user));
    setAuthMethod(method);
    await AsyncStorage.removeItem(QUERY_CACHE_KEY);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { feature: 'auth', action: 'switchAccount' },
      extra: { fromGuest: fromOwner === GUEST_OWNER, mergeIntoTarget },
    });
    throw error;
  }
  await reloadApp();
}

/** After sign-out, brings back guest data that was kept separate. Returns whether any came back. */
export function restoreGuestData(): boolean {
  try {
    return restoreVault({ store: Storage, owner: GUEST_OWNER }) > 0;
  } catch (error) {
    Sentry.captureException(error, { tags: { feature: 'auth', action: 'restoreGuestData' } });
    return false;
  }
}

/** Warns before another account takes over the device. Resolves true to switch. */
export function confirmAccountSwitch(previousEmail: string): Promise<boolean> {
  return new Promise((resolve) => {
    showAlert({
      title: t('auth.switchAccountTitle'),
      message: t('auth.switchAccountMessage', { email: previousEmail }),
      buttons: [
        { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('auth.switchAccount'), onPress: () => resolve(true) },
      ],
    });
  });
}

/** Asks whether guest data joins an existing account. Dismissing keeps it separate. */
export function askAboutGuestData(): Promise<'add' | 'separate'> {
  return new Promise((resolve) => {
    showAlert({
      title: t('auth.guestDataTitle'),
      message: t('auth.guestDataMessage'),
      buttons: [
        { text: t('auth.keepSeparate'), style: 'cancel', onPress: () => resolve('separate') },
        { text: t('auth.addToAccount'), onPress: () => resolve('add') },
      ],
    });
  });
}

import { showAlert } from '@packrat/ui/src/alert-host';
import { safeJsonStringify } from '@packrat/utils';
import * as Sentry from '@sentry/react-native';
import { userStore } from 'expo-app/features/auth/store';
import {
  GUEST_OWNER,
  hasLocalContent,
  hasVault,
  type LocalOwner,
  resolveLocalOwner,
  writePartitionJournal,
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

/** Normalized email of the account created by a sign-up in this run, if any. */
let justSignedUpEmail: string | null = null;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** A sign-up in this run makes that account's first sign-in a brand-new account, whatever its timestamps say. */
export function markJustSignedUp(email: string): void {
  justSignedUpEmail = normalizeEmail(email);
}

/**
 * Whether `email` is the account just signed up. Clears the marker on a match only, so a
 * sign-in to some other account never inherits the new-account treatment.
 */
export function consumeJustSignedUp(email: string | undefined): boolean {
  if (!email || justSignedUpEmail === null || normalizeEmail(email) !== justSignedUpEmail)
    return false;
  justSignedUpEmail = null;
  return true;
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
 * Hands the device's data to `user`: what is here now is put aside for `fromOwner` (or, with
 * `fromOwner: null`, folded into the account's own data), and whatever `user` left here before
 * comes back. The move is recorded and applied on relaunch before any store loads, so nothing
 * held in memory can write the outgoing owner's rows or queued changes into the new partition.
 */
export async function switchAccount({
  fromOwner,
  user,
  method,
}: {
  fromOwner: string | null;
  user: User;
  method: AuthMethod;
}): Promise<void> {
  Sentry.addBreadcrumb({
    category: 'auth',
    message: 'Scheduling local data partition switch',
    level: 'info',
    data: { fromGuest: fromOwner === GUEST_OWNER, merge: fromOwner === null },
  });
  try {
    writePartitionJournal({
      store: Storage,
      operation: {
        kind: 'switch',
        fromOwner,
        toUserId: user.id,
        toUserJson: safeJsonStringify(user),
        method,
      },
    });
    await AsyncStorage.removeItem(QUERY_CACHE_KEY);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { feature: 'auth', action: 'switchAccount' },
      extra: { fromGuest: fromOwner === GUEST_OWNER, merge: fromOwner === null },
    });
    throw error;
  }
  await reloadApp();
}

/**
 * Sign-out and account deletion: the active partition is dropped on the next launch, before any
 * store loads, and guest data kept separate earlier comes back. The caller reloads.
 */
export function scheduleLocalDataClear(): void {
  try {
    writePartitionJournal({ store: Storage, operation: { kind: 'clear' } });
  } catch (error) {
    Sentry.captureException(error, { tags: { feature: 'auth', action: 'scheduleLocalDataClear' } });
    throw error;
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

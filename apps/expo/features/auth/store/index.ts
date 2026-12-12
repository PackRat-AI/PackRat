export * from './user';

import { observable, observe } from '@legendapp/state';
import Storage from 'expo-app/lib/expoSqliteKvStore';
import { userStore } from './user';

/** An account is on this device. Stays true while its sign-in has lapsed: the app keeps working. */
export const isAuthed = observable(false);

const SESSION_EXPIRED_KEY = 'authSessionExpired';

function readSessionExpired(): boolean {
  try {
    return Storage.getItemSync(SESSION_EXPIRED_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * The server definitively rejected this account's sign-in. Persisted with the account's local data
 * so a relaunch stays paused instead of re-learning it from a burst of 401s.
 */
export const sessionExpired = observable(readSessionExpired());

observe(() => {
  const expired = sessionExpired.get();
  try {
    if (expired) Storage.setItemSync(SESSION_EXPIRED_KEY, 'true');
    else Storage.removeItemSync(SESSION_EXPIRED_KEY);
  } catch {
    // Storage unavailable (tests, web without SQLite); the in-memory flag still pauses sync.
  }
});

const ACCOUNT_SWITCH_PENDING_KEY = 'authAccountSwitchPending';

function readAccountSwitchPending(): boolean {
  try {
    return Storage.getItemSync(ACCOUNT_SWITCH_PENDING_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Another account has signed in and its switch is not settled: the user is still deciding, the
 * switch failed before the restart, or the declined session could not be removed. The stored session
 * belongs to that account, so this account's queued writes must not go out on it. Persisted so a
 * restart mid-decision keeps sync paused until launch settles it.
 */
export const accountSwitchPending = observable(readAccountSwitchPending());

observe(() => {
  const pending = accountSwitchPending.get();
  try {
    if (pending) Storage.setItemSync(ACCOUNT_SWITCH_PENDING_KEY, 'true');
    else Storage.removeItemSync(ACCOUNT_SWITCH_PENDING_KEY);
  } catch {
    // Storage unavailable (tests, web without SQLite); the in-memory flag still pauses sync.
  }
});

/** Sync may talk to the server: an account is here and its sign-in is good. Stores wait on this. */
export const canSync = observable(false);

observe(() => {
  isAuthed.set(userStore.get() !== null);
});

observe(() => {
  canSync.set(isAuthed.get() && !sessionExpired.get() && !accountSwitchPending.get());
});

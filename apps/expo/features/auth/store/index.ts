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

/**
 * Another account has signed in and the user is still deciding whether to switch to it. The stored
 * session already belongs to that account, so this account's queued writes must not go out on it.
 */
export const accountSwitchPending = observable(false);

/** Sync may talk to the server: an account is here and its sign-in is good. Stores wait on this. */
export const canSync = observable(false);

observe(() => {
  isAuthed.set(userStore.get() !== null);
});

observe(() => {
  canSync.set(isAuthed.get() && !sessionExpired.get() && !accountSwitchPending.get());
});

import { observable } from '@legendapp/state';
import * as Sentry from '@sentry/react-native';
import { accountSwitchPending, sessionExpired, userStore } from 'expo-app/features/auth/store';
import {
  type AuthMethod,
  classifySessionCheck,
  parseAuthMethod,
  type SessionCheckOutcome,
  shouldOpenReauthPrompt,
} from 'expo-app/features/auth/utils/sessionHealth';
import { authClient } from 'expo-app/lib/auth-client';
import Storage from 'expo-app/lib/expoSqliteKvStore';
import { GoogleSignin } from 'expo-app/lib/googleSignin';

/**
 * Thrown before a request leaves the device while the account's sign-in has lapsed. Sync retries
 * stay local instead of hammering the API, and foreground actions turn it into a sign-in prompt.
 */
export class SessionExpiredError extends Error {
  constructor() {
    super('Sign-in has expired');
    this.name = 'SessionExpiredError';
  }
}

export function isSessionExpiredError(error: unknown): boolean {
  return error instanceof SessionExpiredError;
}

const AUTH_METHOD_KEY = 'authMethod';

/** How this device's account last signed in. Lives with the account's local data. */
export function getAuthMethod(): AuthMethod | null {
  try {
    return parseAuthMethod(Storage.getItemSync(AUTH_METHOD_KEY));
  } catch {
    return null;
  }
}

export function setAuthMethod(method: AuthMethod): void {
  try {
    Storage.setItemSync(AUTH_METHOD_KEY, method);
  } catch (error) {
    Sentry.captureException(error, { tags: { feature: 'auth', action: 'setAuthMethod' } });
  }
}

/** The sign-in sheet's visibility. One host renders it; anything may ask for it. */
export const reauthPrompt = observable({ open: false, lastClosedAt: null as number | null });

/**
 * Opens the sign-in sheet for an action that needs the server. Returns whether it opened, so a
 * burst of failures from one action prompts once and a just-dismissed sheet stays dismissed.
 */
export function requestReauthPrompt(): boolean {
  const { open, lastClosedAt } = reauthPrompt.peek();
  const shouldOpen = shouldOpenReauthPrompt({
    isExpired: sessionExpired.peek(),
    isOpen: open,
    lastClosedAt,
    now: Date.now(),
  });
  if (shouldOpen) {
    Sentry.addBreadcrumb({ category: 'auth', message: 'Re-auth prompt opened', level: 'info' });
    reauthPrompt.open.set(true);
  }
  return shouldOpen;
}

/** Opens the sheet from an explicit tap, which the automatic-prompt cooldown must not swallow. */
export function openReauthPrompt(): void {
  if (!sessionExpired.peek() || reauthPrompt.open.peek()) return;
  Sentry.addBreadcrumb({
    category: 'auth',
    message: 'Re-auth prompt opened by tap',
    level: 'info',
  });
  reauthPrompt.open.set(true);
}

export function closeReauthPrompt(): void {
  reauthPrompt.set({ open: false, lastClosedAt: Date.now() });
}

/**
 * Gate for a foreground action that needs the server. While the sign-in has lapsed it opens the
 * sheet (at most once per action) and returns false, so the caller stops.
 */
export function ensureSessionForAction(): boolean {
  if (!sessionExpired.peek()) return true;
  requestReauthPrompt();
  return false;
}

/** Marks the sign-in good again: sync resumes and pending local changes upload. */
/** Advances on every sign-in or restore, so a session check started before it cannot undo it. */
let sessionGeneration = 0;

export function markSessionRestored(): void {
  sessionGeneration += 1;
  sessionExpired.set(false);
  if (reauthPrompt.open.peek()) closeReauthPrompt();
}

async function checkSession(): Promise<SessionCheckOutcome> {
  try {
    const { data, error } = await authClient.getSession();
    return classifySessionCheck({ data, error });
  } catch (thrown) {
    return classifySessionCheck({ thrown });
  }
}

/**
 * Signs back in with the Google account already authorized on this device, without any UI. Only
 * counts if it lands on the same account the local data belongs to.
 */
async function trySilentGoogleSignIn(): Promise<boolean> {
  const method = getAuthMethod();
  if (method !== 'google' && !(method === null && GoogleSignin.hasPreviousSignIn())) return false;
  try {
    const response = await GoogleSignin.signInSilently();
    if (response.type !== 'success' || !response.data.idToken) return false;
    const { data, error } = await authClient.signIn.social({
      provider: 'google',
      idToken: { token: response.data.idToken },
    });
    const signedInId = data && 'user' in data ? data.user?.id : undefined;
    if (error || !signedInId) return false;
    if (signedInId !== userStore.peek()?.id) {
      // Google remembered a different account; never let it adopt this one's data.
      await authClient.signOut();
      return false;
    }
    setAuthMethod('google');
    return true;
  } catch (error) {
    Sentry.captureException(error, { tags: { feature: 'auth', action: 'silentGoogleSignIn' } });
    return false;
  }
}

/**
 * At launch, the stored session belongs to another account than the data on this device: a switch
 * was never settled (the app stopped while the user was deciding, or the switch failed). That
 * account's session is ended so nothing of this account's syncs under it; this account's own sign-in
 * is gone, so it stays expired until the user signs back in.
 */
export async function endUnsettledSession(): Promise<void> {
  accountSwitchPending.set(true);
  Sentry.addBreadcrumb({
    category: 'auth',
    message: 'Ending an unsettled account switch',
    level: 'warning',
  });
  try {
    const { error } = await authClient.signOut();
    if (error) throw error;
    sessionExpired.set(true);
    accountSwitchPending.set(false);
  } catch (error) {
    // Sync stays paused; the next launch tries again.
    Sentry.captureException(error, { tags: { feature: 'auth', action: 'endUnsettledSession' } });
  }
}

let pendingVerification: Promise<SessionCheckOutcome> | null = null;

/**
 * Re-checks the session after a 401 or on launch. Only a definitive rejection counts, and only
 * after a silent sign-in has been tried; network errors and 5xx leave everything as it was.
 * Concurrent callers share one check.
 */
export function verifySession(): Promise<SessionCheckOutcome> {
  pendingVerification ??= (async () => {
    if (!userStore.peek()) return 'unknown' as const;
    const generation = sessionGeneration;
    const outcome = await checkSession();
    if (outcome === 'valid') {
      markSessionRestored();
      return outcome;
    }
    if (outcome === 'unknown') return outcome;
    if (generation !== sessionGeneration) {
      // A sign-in finished while this check was in flight; its answer is stale, and a silent
      // sign-in now could overwrite or clear the newer session.
      return 'valid' as const;
    }

    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Session rejected; trying silent sign-in',
      level: 'info',
    });
    if (await trySilentGoogleSignIn()) {
      Sentry.addBreadcrumb({
        category: 'auth',
        message: 'Silent sign-in recovered',
        level: 'info',
      });
      markSessionRestored();
      return 'valid' as const;
    }
    Sentry.addBreadcrumb({ category: 'auth', message: 'Sign-in expired', level: 'warning' });
    sessionExpired.set(true);
    return outcome;
  })().finally(() => {
    pendingVerification = null;
  });
  return pendingVerification;
}

import { when } from '@legendapp/state';
import { WEIGHT_UNITS } from '@packrat/constants';
import { clientEnvs } from '@packrat/env/expo-client';
import { asBoolean, asString } from '@packrat/guards';
import * as Sentry from '@sentry/react-native';
import {
  endUnsettledSession,
  markSessionRestored,
  verifySession,
} from 'expo-app/features/auth/lib/session';
import { accountSwitchPending, userStore, userSyncState } from 'expo-app/features/auth/store';
import AsyncStorage from 'expo-app/lib/asyncStorage';
import { authClient } from 'expo-app/lib/auth-client';
import Storage from 'expo-app/lib/expoSqliteKvStore';
import { GoogleSignin } from 'expo-app/lib/googleSignin';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

const AUTH_VERSION_KEY = 'auth_version';
const CURRENT_AUTH_VERSION = 'v2';

async function runVersionGateMigration() {
  const authVersion = await AsyncStorage.getItem(AUTH_VERSION_KEY);
  if (authVersion === CURRENT_AUTH_VERSION) return;

  // Clear legacy integer-ID tokens from v1 auth system
  await Storage.removeItem('access_token');
  await Storage.removeItem('refresh_token');
  await AsyncStorage.setItem(AUTH_VERSION_KEY, CURRENT_AUTH_VERSION);
}

function applySessionUser(sessionUser: Record<string, unknown>) {
  const name = asString(sessionUser.name) ?? '';
  const userId = asString(sessionUser.id) ?? '';
  const email = asString(sessionUser.email) ?? '';

  // Keep Sentry user identity in sync with the session.
  Sentry.setUser({ id: userId, email, username: name });

  // Better Auth's getSession() may not return additionalFields (e.g. avatarUrl,
  // firstName, lastName) if the session was created before those fields were
  // added or if the client doesn't request them. Preserve existing persisted
  // values for those fields rather than overwriting with null.
  const existingUser = userStore.get();

  userStore.set({
    id: asString(sessionUser.id) ?? '',
    email: asString(sessionUser.email) ?? '',
    firstName:
      asString(sessionUser.firstName) ??
      (name.split(' ')[0] || undefined) ??
      existingUser?.firstName ??
      '',
    lastName:
      asString(sessionUser.lastName) ??
      (name.split(' ').slice(1).join(' ') || undefined) ??
      existingUser?.lastName ??
      '',
    role: asString(sessionUser.role) ?? existingUser?.role ?? 'USER',
    emailVerified: asBoolean(sessionUser.emailVerified) ?? null,
    avatarUrl:
      asString(sessionUser.avatarUrl) ??
      asString(sessionUser.image) ??
      existingUser?.avatarUrl ??
      null,
    createdAt: asString(sessionUser.createdAt) ?? existingUser?.createdAt ?? null,
    updatedAt: asString(sessionUser.updatedAt) ?? existingUser?.updatedAt ?? null,
    preferredWeightUnit:
      (WEIGHT_UNITS.includes(sessionUser.preferredWeightUnit as never)
        ? (sessionUser.preferredWeightUnit as import('@packrat/constants').WeightUnit)
        : undefined) ??
      existingUser?.preferredWeightUnit ??
      'g',
  });
}

function isDefinitiveAuthFailure(error: unknown): boolean {
  const status = (error as { status?: number })?.status;
  return status === 401 || status === 403;
}

export function useAuthInit() {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    GoogleSignin.configure({
      webClientId: clientEnvs.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
      iosClientId: Platform.OS === 'ios' ? clientEnvs.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID : undefined,
      offlineAccess: false,
      hostedDomain: '',
      forceCodeForRefreshToken: true,
      accountName: '',
      scopes: ['profile', 'email'],
    });
  }, []);

  useEffect(() => {
    const navigate = (target: Parameters<typeof router.replace>[0]) => {
      // On web, expo-router's navigationRef may not be ready yet during
      // Strict Mode double-mount — defer by one event loop tick.
      if (Platform.OS === 'web') {
        setTimeout(() => router.replace(target), 0);
      } else {
        router.replace(target);
      }
    };

    const initializeAuth = async () => {
      await runVersionGateMigration();

      // Wait for SQLite persist to hydrate userStore before reading cached user
      await when(userSyncState.isPersistLoaded);

      const rawCachedUser = userStore.get();
      const cachedUser = rawCachedUser?.id ? rawCachedUser : null;
      const hasSkippedLogin = await AsyncStorage.getItem('skipped_login');

      if (cachedUser || hasSkippedLogin === 'true') {
        // Unblock UI immediately — the app is offline-first
        setIsLoading(false);

        // Guests have no session to refresh; skip the check entirely
        if (!cachedUser) return;

        // Refresh the session in the background. The app never signs anyone out from here: a
        // definitive rejection hands over to verifySession, which tries a silent sign-in and
        // otherwise pauses sync while the app keeps working. Network errors change nothing.
        authClient
          .getSession()
          .then(({ data: session, error }) => {
            if (error) {
              if (isDefinitiveAuthFailure(error)) {
                // No session is stored, so no other account's session can be either.
                accountSwitchPending.set(false);
                void verifySession();
              }
              return;
            }
            if (session?.user && session.user.id !== cachedUser.id) {
              // Another account's session with this account's data: an unsettled switch.
              void endUnsettledSession();
              return;
            }
            accountSwitchPending.set(false);
            if (session?.user) {
              // safe-cast: widening Better Auth User to Record<string, unknown> for runtime additional-field access
              applySessionUser(session.user as Record<string, unknown>);
              markSessionRestored();
            } else {
              void verifySession();
            }
          })
          .catch((error) => {
            if (isDefinitiveAuthFailure(error)) void verifySession();
            // Network/transient error — keep cached user silently
          });
        return;
      }

      // No cached user — must reach the server to establish a session
      try {
        const { data: session, error } = await authClient
          .getSession()
          .catch((err) => ({ data: null, error: err as unknown }));

        if (!error && session?.user) {
          // safe-cast: widening Better Auth User to Record<string, unknown> for runtime additional-field access
          applySessionUser(session.user as Record<string, unknown>);
          markSessionRestored();
          setIsLoading(false);
          return;
        }

        // Stay loading after redirecting: mounting the app Stack while the replace to /auth
        // is in flight makes its navigators queue ROUTE_NAMES_CHANGED / PRELOAD actions and
        // then unmount, so React Navigation reports them as unhandled. Auth always returns
        // with router.replace('/'), which mounts a fresh AppLayout.
        navigate({
          pathname: '/auth',
          params: { showSkipLoginBtn: 'true', redirectTo: '/' },
        });
      } catch (error) {
        Sentry.captureException(error, { tags: { auth_action: 'init' } });
        console.error('Failed to initialize auth:', error);
        navigate('/auth');
      }
    };

    initializeAuth();
  }, []);

  return isLoading;
}

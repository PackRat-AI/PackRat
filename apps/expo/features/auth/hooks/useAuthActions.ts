import { asBoolean, asString } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { safeJsonParse } from '@packrat/utils';
import * as Sentry from '@sentry/react-native';
import {
  accountHasDormantData,
  askAboutGuestData,
  confirmAccountSwitch,
  consumeJustSignedUp,
  currentLocalOwner,
  markJustSignedUp,
  reloadApp,
  scheduleLocalDataClear,
  switchAccount,
} from 'expo-app/features/auth/lib/accountSwitch';
import { AuthClientError, toAuthError } from 'expo-app/features/auth/lib/authErrors';
import { markSessionRestored, setAuthMethod } from 'expo-app/features/auth/lib/session';
import { accountSwitchPending, userStore } from 'expo-app/features/auth/store';
import {
  clearActivePartition,
  GUEST_OWNER,
  isNewAccount,
  planSignIn,
} from 'expo-app/features/auth/utils/accountPartitions';
import type { AuthMethod } from 'expo-app/features/auth/utils/sessionHealth';
import type { User } from 'expo-app/features/profile/types';
import { resetSafetyCheckIn } from 'expo-app/features/safety-check-in';
import * as AppleAuthentication from 'expo-app/lib/appleAuthentication';
import AsyncStorage from 'expo-app/lib/asyncStorage';
import { authClient } from 'expo-app/lib/auth-client';
import Storage from 'expo-app/lib/expoSqliteKvStore';
import { GoogleSignin, isErrorWithCode, statusCodes } from 'expo-app/lib/googleSignin';
import { t } from 'expo-app/lib/i18n';
import ImageCacheManager from 'expo-app/lib/utils/ImageCacheManager';
import { queryClient } from 'expo-app/providers/TanstackProvider';
import { type Href, router } from 'expo-router';
import { useAtomValue, useSetAtom } from 'jotai';
import {
  isLoadingAtom,
  isSignOutRedirectingAtom,
  redirectToAtom,
  suppressSignOutNavAtom,
} from '../atoms/authAtoms';

// dismissTo, not replace: when an auth wall pushed /auth over the app, replace would stack a
// second app screen on top of the first and leave a back button on it. dismissTo pops back to
// the existing screen, and falls back to a replace when /auth is the root (cold start, sign-out).
function redirect(route: string) {
  try {
    const parsedRoute = safeJsonParse<Href>(route, { strict: true });
    return router.dismissTo(parsedRoute);
  } catch {
    router.dismissTo(route as Href); // safe-cast: Href = string | HrefObject; string literal branch failed JSON.parse so plain string is the correct type here
  }
}

function mapToUser(raw: Record<string, unknown>): User {
  const name = asString(raw.name) ?? '';
  const spaceIdx = name.indexOf(' ');
  // Prefer explicit firstName/lastName additionalFields from Better Auth over
  // splitting the combined name field, which may be stale after a profile update.
  const firstName = asString(raw.firstName) ?? (spaceIdx >= 0 ? name.slice(0, spaceIdx) : name);
  const lastName = asString(raw.lastName) ?? (spaceIdx >= 0 ? name.slice(spaceIdx + 1) : '');
  return {
    id: asString(raw.id) ?? '',
    email: asString(raw.email) ?? '',
    firstName,
    lastName,
    role: asString(raw.role) ?? 'USER',
    emailVerified: asBoolean(raw.emailVerified) ?? null,
    avatarUrl: asString(raw.avatarUrl) ?? asString(raw.image) ?? null,
    createdAt: asString(raw.createdAt) ?? null,
    updatedAt: asString(raw.updatedAt) ?? null,
    preferredWeightUnit: (raw.preferredWeightUnit as User['preferredWeightUnit']) ?? 'g',
  };
}

type SignInOptions = {
  /** Navigate to the stored redirect after signing in. The in-app sign-in sheet stays put. */
  redirectAfter?: boolean;
  /** Lock the sign-in to this account ("Continue as"). */
  expectedUserId?: string;
};

export function useAuthActions() {
  const setIsLoading = useSetAtom(isLoadingAtom);
  const setIsSignOutRedirecting = useSetAtom(isSignOutRedirectingAtom);
  const redirectTo = useAtomValue(redirectToAtom);
  const setSuppressSignOutNav = useSetAtom(suppressSignOutNavAtom);

  const clearLocalData = async () => {
    queryClient.clear();
    // Only this account's data; other accounts' dormant data and kept-separate guest data stay.
    // Stores still hold the account's rows in memory and would write them back, so the clear is
    // also recorded and re-applied on the relaunch that follows, before any store loads.
    scheduleLocalDataClear();
    clearActivePartition(Storage);
    await AsyncStorage.clear();
    await ImageCacheManager.clearCache();
  };

  const applySession = ({
    user,
    method,
    redirectAfter,
  }: {
    user: User;
    method: AuthMethod;
    redirectAfter: boolean;
  }) => {
    userStore.set(user);
    setAuthMethod(method);

    // Identify the user in Sentry so all subsequent events are tagged.
    Sentry.setUser({
      id: user.id,
      email: user.email,
      username: `${user.firstName} ${user.lastName}`.trim(),
    });

    // Same account back: sync resumes and pending local changes upload. The stored session is now
    // this account's, so no earlier unsettled switch can leak anything.
    accountSwitchPending.set(false);
    markSessionRestored();
    setIsSignOutRedirecting(false);
    if (redirectAfter) redirect(redirectTo);
  };

  /**
   * Decides what a successful sign-in does with the data already on the device, then applies it.
   * Returns false when the user backed out of switching accounts; that sign-in is undone.
   */
  const completeSignIn = async ({
    rawUser,
    method,
    redirectAfter = true,
    expectedUserId,
  }: {
    rawUser: Record<string, unknown>;
    method: AuthMethod;
    redirectAfter?: boolean;
    /** Set by "Continue as": the sign-in must land on this account or it is undone. */
    expectedUserId?: string;
  }): Promise<boolean> => {
    const user = mapToUser(rawUser);
    if (expectedUserId && user.id !== expectedUserId) {
      await abandonSignIn(method);
      showAlert({
        title: t('auth.wrongAccountTitle'),
        message: t('auth.wrongAccountMessage', { email: userStore.peek()?.email ?? '' }),
      });
      return false;
    }
    const owner = currentLocalOwner();
    const plan = planSignIn({
      owner,
      userId: user.id,
      isNew: isNewAccount({
        createdAt: user.createdAt,
        now: Date.now(),
        justSignedUp: consumeJustSignedUp(user.email),
      }),
      hasDormantData: accountHasDormantData(user.id),
    });
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Sign-in ownership plan',
      level: 'info',
      data: { action: plan.action, method },
    });

    switch (plan.action) {
      case 'continue':
      case 'adoptGuestData':
        applySession({ user, method, redirectAfter });
        return true;
      case 'restoreDormant':
        // Nothing here now, and this account's own data is waiting aside: bring it back.
        await switchAccount({ fromOwner: null, user, method });
        return true;
      case 'confirmSwitch': {
        // The new account's session is already stored; hold this account's sync until the
        // choice is made, so none of its queued writes go out under the other account.
        // It lifts only once the other account's session is gone; a switch that fails before the
        // restart leaves it paused, and the next launch ends the unsettled session.
        accountSwitchPending.set(true);
        const confirmed = await confirmAccountSwitch(userStore.peek()?.email ?? '');
        if (!confirmed) {
          if (await abandonSignIn(method)) accountSwitchPending.set(false);
          return false;
        }
        await switchAccount({ fromOwner: plan.previousUserId, user, method });
        return true;
      }
      case 'askAboutGuestData': {
        const choice = await askAboutGuestData();
        if (choice === 'separate') {
          await switchAccount({ fromOwner: GUEST_OWNER, user, method });
        } else if (accountHasDormantData(user.id)) {
          await switchAccount({ fromOwner: null, user, method });
        } else {
          applySession({ user, method, redirectAfter });
        }
        return true;
      }
    }
  };

  /**
   * Undoes a sign-in the user declined to switch to; the device's data stays as it was. Resolves
   * whether the app's session for that account was removed.
   */
  const abandonSignIn = async (method: AuthMethod): Promise<boolean> => {
    // Each step runs on its own: a Google sign-out failure must not leave the app's
    // session for the declined account in place.
    if (method === 'google') {
      try {
        if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
      } catch (error) {
        Sentry.captureException(error, {
          tags: { auth_action: 'abandon_sign_in', step: 'google' },
        });
      }
    }
    try {
      const { error } = await authClient.signOut();
      if (error) throw toAuthError({ source: error, fallback: 'Sign out failed' });
      return true;
    } catch (error) {
      Sentry.captureException(error, { tags: { auth_action: 'abandon_sign_in', step: 'session' } });
      return false;
    }
  };

  const signIn = async ({
    email,
    password,
    redirectAfter = true,
    expectedUserId,
  }: {
    email: string;
    password: string;
  } & SignInOptions): Promise<boolean> => {
    setIsLoading(true);
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Email sign in attempt',
      level: 'info',
      data: { emailDomain: email.split('@')[1] },
    });
    try {
      const { data, error } = await authClient.signIn.email({ email, password });
      if (error?.code === 'EMAIL_NOT_VERIFIED') {
        // The server has just emailed a fresh code; finish on the code screen.
        Sentry.addBreadcrumb({
          category: 'auth',
          message: 'Email sign in awaiting verification',
          level: 'info',
        });
        router.push({
          pathname: '/auth/one-time-password',
          params: { email, mode: 'verification' },
        });
        return false;
      }
      if (error) throw toAuthError({ source: error, fallback: 'Sign in failed' });
      Sentry.addBreadcrumb({ category: 'auth', message: 'Email sign in succeeded', level: 'info' });
      return await completeSignIn({
        rawUser: data.user as Record<string, unknown>, // safe-cast: Better Auth user type omits additionalFields; role/preferredWeightUnit present at runtime
        method: 'email',
        redirectAfter,
        expectedUserId,
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: { auth_method: 'email', auth_action: 'sign_in' },
        extra: {
          ...(error instanceof AuthClientError
            ? { httpStatus: error.status, errorCode: error.code }
            : {}),
        },
      });
      console.error('Sign in error:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const signInWithGoogle = async ({
    redirectAfter = true,
    expectedUserId,
  }: SignInOptions = {}): Promise<boolean> => {
    setIsLoading(true);
    Sentry.addBreadcrumb({ category: 'auth', message: 'Google sign in attempt', level: 'info' });
    try {
      await GoogleSignin.hasPlayServices();
      await GoogleSignin.signIn();
      const { idToken } = await GoogleSignin.getTokens();

      if (!idToken) throw new Error(t('auth.noIdTokenFromGoogle'));

      const { data, error } = await authClient.signIn.social({
        provider: 'google',
        idToken: { token: idToken },
      });
      if (error) throw toAuthError({ source: error, fallback: t('auth.failedToSignInWithGoogle') });
      if (data && 'user' in data && data.user) {
        Sentry.addBreadcrumb({
          category: 'auth',
          message: 'Google sign in succeeded',
          level: 'info',
        });
        return await completeSignIn({
          rawUser: data.user as Record<string, unknown>, // safe-cast: Better Auth user type omits additionalFields; role/preferredWeightUnit present at runtime
          method: 'google',
          redirectAfter,
          expectedUserId,
        });
      }
      return false;
    } catch (error) {
      if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) {
        Sentry.addBreadcrumb({
          category: 'auth',
          message: 'Google sign in cancelled by user',
          level: 'info',
        });
        console.log(t('auth.userCancelledLogin'));
      } else if (isErrorWithCode(error) && error.code === statusCodes.IN_PROGRESS) {
        Sentry.addBreadcrumb({
          category: 'auth',
          message: 'Google sign in already in progress',
          level: 'warning',
        });
        console.log(t('auth.signInInProgress'));
      } else if (isErrorWithCode(error) && error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        Sentry.captureException(error, {
          tags: { auth_method: 'google', auth_action: 'sign_in', error_type: 'play_services' },
        });
        console.log(t('auth.playServicesNotAvailable'));
      } else {
        Sentry.captureException(error, {
          tags: { auth_method: 'google', auth_action: 'sign_in' },
          extra:
            error instanceof AuthClientError
              ? { httpStatus: error.status, errorCode: error.code }
              : {},
        });
        console.error('Google sign in error:', error);
      }
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const signInWithApple = async ({
    redirectAfter = true,
    expectedUserId,
  }: SignInOptions = {}): Promise<boolean> => {
    setIsLoading(true);
    Sentry.addBreadcrumb({ category: 'auth', message: 'Apple sign in attempt', level: 'info' });
    try {
      const isAvailable = await AppleAuthentication.isAvailableAsync();
      if (!isAvailable) throw new Error(t('auth.appleSignInNotAvailable'));

      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });

      const { data, error } = await authClient.signIn.social({
        provider: 'apple',
        idToken: { token: credential.identityToken ?? '' },
      });
      if (error) throw toAuthError({ source: error, fallback: 'Apple sign in failed' });
      if (data && 'user' in data && data.user) {
        Sentry.addBreadcrumb({
          category: 'auth',
          message: 'Apple sign in succeeded',
          level: 'info',
        });
        return await completeSignIn({
          rawUser: data.user as Record<string, unknown>, // safe-cast: Better Auth user type omits additionalFields; role/preferredWeightUnit present at runtime
          method: 'apple',
          redirectAfter,
          expectedUserId,
        });
      }
      return false;
    } catch (error) {
      Sentry.captureException(error, {
        tags: { auth_method: 'apple', auth_action: 'sign_in' },
        extra:
          error instanceof AuthClientError
            ? { httpStatus: error.status, errorCode: error.code }
            : {},
      });
      console.error('Apple sign in error:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const signUp = async ({
    email,
    password,
    firstName,
    lastName,
  }: {
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
  }) => {
    setIsLoading(true);
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Email sign up attempt',
      level: 'info',
      data: {
        emailDomain: email.split('@')[1],
        hasFirstName: !!firstName,
        hasLastName: !!lastName,
      },
    });
    try {
      const name = [firstName, lastName].filter(Boolean).join(' ') || email;
      const { error } = await authClient.signUp.email({ email, password, name });
      if (error) throw toAuthError({ source: error, fallback: 'Sign up failed' });
      markJustSignedUp(email);
      Sentry.addBreadcrumb({
        category: 'auth',
        message: 'Email sign up succeeded',
        level: 'info',
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: { auth_method: 'email', auth_action: 'sign_up' },
        extra: {
          ...(error instanceof AuthClientError
            ? { httpStatus: error.status, errorCode: error.code }
            : {}),
        },
      });
      console.error('Registration error:', error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    // Suppress AppLayout's auto-navigation to /auth so the profile screen can
    // show a post-sign-out prompt and handle navigation itself.
    setSuppressSignOutNav(true);
    setIsSignOutRedirecting(true);
    setIsLoading(true);
    Sentry.addBreadcrumb({ category: 'auth', message: 'Sign out initiated', level: 'info' });
    try {
      const isSignedIn = await GoogleSignin.hasPreviousSignIn();
      if (isSignedIn) await GoogleSignin.signOut();
      await authClient.signOut();
      // Clear user identity from Sentry on sign-out.
      Sentry.setUser(null);
    } catch (error) {
      Sentry.captureException(error, {
        tags: { auth_action: 'sign_out' },
        extra:
          error instanceof AuthClientError
            ? { httpStatus: error.status, errorCode: error.code }
            : {},
      });
      console.error('Sign out error:', error);
    } finally {
      userStore.set(null);
      markSessionRestored();
      await resetSafetyCheckIn();
      await clearLocalData();
      // isLoadingAtom intentionally left true — the caller (profile/handleSignOut)
      // shows a post-sign-out Alert and is responsible for clearing it and
      // navigating (either to '/' for guest mode or to /auth via releasing
      // suppressSignOutNav while isLoadingAtom is still true).
    }
  };

  const forgotPassword = async (email: string) => {
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Password reset requested',
      level: 'info',
      data: { emailDomain: email.split('@')[1] },
    });
    const { error } = await authClient.requestPasswordReset({
      email,
      redirectTo: 'packrat://reset-password',
    });
    if (error) {
      const err = toAuthError({ source: error, fallback: 'Forgot password failed' });
      Sentry.captureException(err, {
        tags: { auth_action: 'forgot_password' },
        extra: { httpStatus: error.status, errorCode: error.code },
      });
      throw err;
    }
  };

  const resetPassword = async ({
    opts,
  }: {
    email?: string;
    opts: { token: string; newPassword: string };
  }) => {
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Password reset submitted',
      level: 'info',
    });
    const { error } = await authClient.resetPassword({
      token: opts.token,
      newPassword: opts.newPassword,
    });
    if (error) {
      const err = toAuthError({ source: error, fallback: 'Reset password failed' });
      Sentry.captureException(err, {
        tags: { auth_action: 'reset_password' },
        extra: { httpStatus: error.status, errorCode: error.code },
      });
      throw err;
    }
  };

  const verifyEmail = async ({ email, code }: { email: string; code: string }) => {
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Email verification submitted',
      level: 'info',
    });
    const { data, error } = await authClient.emailOtp.verifyEmail({ email, otp: code });
    if (error) {
      const err = toAuthError({ source: error, fallback: 'Email verification failed' });
      Sentry.captureException(err, {
        tags: { auth_action: 'verify_email' },
        extra: { httpStatus: error.status, errorCode: error.code },
      });
      throw err;
    }

    const session = await authClient.getSession();
    if (session.data?.user) {
      await completeSignIn({
        rawUser: session.data.user as Record<string, unknown>, // safe-cast: Better Auth user type omits additionalFields; role/preferredWeightUnit present at runtime
        method: 'email',
      });
    }
    return data;
  };

  const resendVerificationEmail = async (email: string) => {
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Verification email resend requested',
      level: 'info',
      data: { emailDomain: email.split('@')[1] },
    });
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email,
      type: 'email-verification',
    });
    if (error) {
      const err = toAuthError({ source: error, fallback: 'Failed to resend verification email' });
      Sentry.captureException(err, {
        tags: { auth_action: 'resend_verification' },
        extra: { httpStatus: error.status, errorCode: error.code },
      });
      throw err;
    }
  };

  const deleteAccount = async () => {
    setIsLoading(true);
    Sentry.addBreadcrumb({
      category: 'auth',
      message: 'Account deletion initiated',
      level: 'warning',
    });
    try {
      const { error } = await authClient.deleteUser();
      if (error) throw toAuthError({ source: error, fallback: 'Delete account failed' });
      Sentry.setUser(null);
      userStore.set(null);
      await resetSafetyCheckIn();
      await clearLocalData();
      await reloadApp();
    } catch (error) {
      Sentry.captureException(error, {
        tags: { auth_action: 'delete_account' },
        extra:
          error instanceof AuthClientError
            ? { httpStatus: error.status, errorCode: error.code }
            : {},
      });
      console.error('Delete account error:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  return {
    signIn,
    signInWithGoogle,
    signInWithApple,
    signUp,
    signOut,
    forgotPassword,
    resetPassword,
    verifyEmail,
    resendVerificationEmail,
    deleteAccount,
  };
}

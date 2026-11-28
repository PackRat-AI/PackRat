import { use$ } from '@legendapp/state/react';
import { showAlert } from '@packrat/ui/src/alert-host';
import { Avatar, AvatarFallback } from '@packrat/ui/src/avatar';
import { Sheet, SheetView, useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { TextField } from '@packrat/ui/src/text-field';
import { Icon } from 'expo-app/components/Icon';
import { useAuthActions } from 'expo-app/features/auth/hooks/useAuthActions';
import { AuthClientError } from 'expo-app/features/auth/lib/authErrors';
import { closeReauthPrompt, getAuthMethod, reauthPrompt } from 'expo-app/features/auth/lib/session';
import { userStore } from 'expo-app/features/auth/store';
import { isErrorWithCode, statusCodes } from 'expo-app/lib/googleSignin';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { type Href, router, usePathname } from 'expo-router';
import * as React from 'react';
import { Platform, View } from 'react-native';

type Busy = 'google' | 'apple' | 'email' | null;

function isUserCancellation(error: unknown): boolean {
  return (
    isErrorWithCode(error) &&
    (error.code === statusCodes.SIGN_IN_CANCELLED || error.code === statusCodes.IN_PROGRESS)
  );
}

/**
 * "Sign in to sync": an MD3 modal bottom sheet raised by a server-needing action while the
 * account's sign-in has lapsed. It continues as the same account with the method it used last;
 * switching accounts is a deliberate secondary path through the regular sign-in screen.
 */
export function ReauthSheet() {
  const sheetRef = useSheetRef();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const pathname = usePathname();
  const isOpen = use$(reauthPrompt.open);
  const user = use$(userStore);
  const { signIn, signInWithGoogle, signInWithApple } = useAuthActions();
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState<Busy>(null);
  // Programmatic dismissals (success, navigation) must not count as the user closing the sheet.
  const presentedRef = React.useRef(false);

  React.useEffect(() => {
    if (isOpen && !presentedRef.current) {
      presentedRef.current = true;
      setPassword('');
      sheetRef.current?.present();
    } else if (!isOpen && presentedRef.current) {
      presentedRef.current = false;
      sheetRef.current?.dismiss();
    }
  }, [isOpen, sheetRef]);

  const handleDismiss = () => {
    presentedRef.current = false;
    if (reauthPrompt.open.peek()) closeReauthPrompt();
  };

  const method = getAuthMethod();
  const showGoogle = method === 'google' || method === null;
  const showApple = method === 'apple' && Platform.OS === 'ios';
  const showPassword = method === 'email' || method === null || (method === 'apple' && !showApple);

  const displayName =
    user?.firstName || user?.lastName
      ? `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim()
      : (user?.email?.split('@')[0] ?? '');
  const initials = (displayName || user?.email || '?').slice(0, 2).toUpperCase();

  const run = async (kind: Exclude<Busy, null>, action: () => Promise<boolean>) => {
    setBusy(kind);
    try {
      await action();
    } catch (error) {
      // The sign-in actions already report to Sentry; here we only tell the user.
      if (isUserCancellation(error)) return;
      showAlert({
        title: t('auth.loginFailed'),
        message:
          error instanceof AuthClientError || error instanceof Error
            ? error.message
            : t('errors.tryAgain'),
      });
    } finally {
      setBusy(null);
    }
  };

  const expectedUserId = user?.id;
  const handleGoogle = () =>
    run('google', () => signInWithGoogle({ redirectAfter: false, expectedUserId }));
  const handleApple = () =>
    run('apple', () => signInWithApple({ redirectAfter: false, expectedUserId }));
  const handlePassword = () => {
    if (!user?.email || !password) return;
    return run('email', () =>
      signIn({ email: user.email, password, redirectAfter: false, expectedUserId }),
    );
  };

  const leaveTo = (href: Href) => {
    closeReauthPrompt();
    router.push(href);
  };

  return (
    <Sheet ref={sheetRef} enableDynamicSizing onDismiss={handleDismiss}>
      <SheetView className="px-6 pb-8">
        <View testID={testIds.reauth.sheet}>
          <View className="mb-4 mt-2 items-center">
            <View className="h-14 w-14 items-center justify-center rounded-full bg-primary/10">
              <Icon
                name="cloud-sync-outline"
                materialIcon={{ type: 'MaterialCommunityIcons', name: 'cloud-sync-outline' }}
                size={28}
                color={colors.primary}
              />
            </View>
          </View>

          <Text variant="title2" className="mb-2 text-center font-semibold">
            {t('auth.syncSignInTitle')}
          </Text>
          <Text variant="subhead" className="mb-5 text-center text-muted-foreground" wrap>
            {t('auth.syncSignInMessage')}
          </Text>

          <View className="mb-5 flex-row items-center gap-3 rounded-2xl border border-border bg-card p-3">
            <Avatar alt={displayName} className="h-10 w-10">
              <AvatarFallback>
                <Text className="font-medium text-white dark:text-background">{initials}</Text>
              </AvatarFallback>
            </Avatar>
            <View className="flex-1">
              {!!displayName && (
                <Text variant="callout" className="font-medium" numberOfLines={1}>
                  {displayName}
                </Text>
              )}
              <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
                {user?.email ?? ''}
              </Text>
            </View>
          </View>

          <View className="gap-3">
            {showGoogle && (
              <Button
                testID={testIds.reauth.googleBtn}
                variant={showPassword ? 'outlined' : 'filled'}
                onPress={handleGoogle}
                disabled={busy !== null}
                className="w-full"
              >
                {busy === 'google' ? (
                  <ActivityIndicator />
                ) : (
                  <Text>{t('auth.continueWithGoogle')}</Text>
                )}
              </Button>
            )}

            {showApple && (
              <Button
                testID={testIds.reauth.appleBtn}
                onPress={handleApple}
                disabled={busy !== null}
                className="w-full"
              >
                {busy === 'apple' ? (
                  <ActivityIndicator />
                ) : (
                  <Text>{t('auth.continueWithApple')}</Text>
                )}
              </Button>
            )}

            {showPassword && (
              <>
                <TextField
                  testID={testIds.reauth.passwordInput}
                  label={t('common.password')}
                  secureTextEntry
                  textContentType="password"
                  autoComplete="current-password"
                  returnKeyType="done"
                  value={password}
                  onChangeText={setPassword}
                  onSubmitEditing={handlePassword}
                  editable={busy === null}
                />
                <Button
                  testID={testIds.reauth.signInBtn}
                  onPress={handlePassword}
                  disabled={busy !== null || !password}
                  className="w-full"
                >
                  {busy === 'email' ? (
                    <ActivityIndicator color={colors.primaryForeground} />
                  ) : (
                    <Text>{t('auth.signInToSyncAction')}</Text>
                  )}
                </Button>
                <Button
                  testID={testIds.reauth.forgotPasswordBtn}
                  variant="text"
                  onPress={() => leaveTo('/auth/(login)/forgot-password')}
                  disabled={busy !== null}
                  className="self-center"
                >
                  <Text className="text-primary">{t('auth.forgotPassword')}</Text>
                </Button>
              </>
            )}
          </View>

          <View className="mt-4 flex-row items-center justify-between">
            <Button
              testID={testIds.reauth.differentAccountBtn}
              variant="text"
              onPress={() => leaveTo({ pathname: '/auth', params: { redirectTo: pathname } })}
              disabled={busy !== null}
            >
              <Text className="text-primary">{t('auth.useDifferentAccount')}</Text>
            </Button>
            <Button
              testID={testIds.reauth.notNowBtn}
              variant="text"
              onPress={closeReauthPrompt}
              disabled={busy !== null}
            >
              <Text className="text-primary">{t('auth.notNow')}</Text>
            </Button>
          </View>
        </View>
      </SheetView>
    </Sheet>
  );
}

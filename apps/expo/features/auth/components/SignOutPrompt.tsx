import { AlertAnchor, type AlertMethods } from '@packrat/ui/src/alert';
import { showSignOutPromptAtom } from 'expo-app/features/auth/atoms/authAtoms';
import { reloadApp } from 'expo-app/features/auth/lib/accountSwitch';
import AsyncStorage from 'expo-app/lib/asyncStorage';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useSetAtom } from 'jotai';
import { useEffect, useRef } from 'react';

/**
 * Post-sign-out choice: stay a guest or sign in again. Material 3 AlertDialog (Compose) on
 * Android. Back or a scrim tap counts as staying logged out, the cancel slot.
 */
export function SignOutPrompt() {
  const { t } = useTranslation();
  const alertRef = useRef<AlertMethods>(null);
  const setShowSignOutPrompt = useSetAtom(showSignOutPromptAtom);

  useEffect(() => {
    alertRef.current?.alert({
      title: t('auth.loggedOut'),
      message: t('auth.loggedOutMessage'),
      buttons: [
        {
          text: t('auth.stayLoggedOut'),
          style: 'cancel',
          onPress: async () => {
            // The spinner stays up until the relaunch; nothing renders the stale stores meanwhile.
            setShowSignOutPrompt(false);
            await AsyncStorage.setItem('skipped_login', 'true');
            // Relaunch so no store keeps the signed-out account's rows in memory; the launch
            // drops them and brings back guest data kept separate earlier.
            await reloadApp();
          },
        },
        {
          text: t('auth.signInAgain'),
          style: 'destructive',
          onPress: async () => {
            // Relaunch for the same reason; with no account and no guest choice, the launch opens
            // the sign-in screen.
            setShowSignOutPrompt(false);
            await AsyncStorage.removeItem('skipped_login');
            await reloadApp();
          },
        },
      ],
    });
  }, [t, setShowSignOutPrompt]);

  return <AlertAnchor ref={alertRef} />;
}

import { use$ } from '@legendapp/state/react';
import { isAuthed } from 'expo-app/features/auth/store';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';

/** Shared packs show only with the flag on and someone signed in. */
export function useSharedPacksAvailable() {
  const enabled = useFeatureFlag('enableSharedPacks');
  const signedIn = use$(isAuthed);
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();
  return {
    enabled: Boolean(enabled),
    signedIn,
    /** Whether shared-packs queries may run now. */
    canQuery: Boolean(enabled) && signedIn && isQueryEnabledWithAccessToken,
  };
}

import { withAuthWall } from 'expo-app/features/auth/hocs/withAuthWall';
import { SharedPackAuthWall } from 'expo-app/features/packs/screens/SharedPackAuthWall';
import { SharedPacksScreen } from 'expo-app/features/shared-packs/screens/SharedPacksScreen';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { Redirect } from 'expo-router';

const SignedInSharedPacks = withAuthWall({
  Component: SharedPacksScreen,
  AuthWall: SharedPackAuthWall,
});

export default function SharedPacksRoute() {
  const enabled = useFeatureFlag('enableSharedPacks');
  if (!enabled) return <Redirect href="/" />;
  return <SignedInSharedPacks />;
}

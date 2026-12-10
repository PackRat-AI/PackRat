import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { withAuthWall } from 'expo-app/features/auth/hocs/withAuthWall';
import { SharedPackAuthWall } from 'expo-app/features/packs/screens/SharedPackAuthWall';
import { SharedPacksScreen } from 'expo-app/features/shared-packs/screens/SharedPacksScreen';
import { useResolvedFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { Redirect } from 'expo-router';
import { View } from 'react-native';

const SignedInSharedPacks = withAuthWall({
  Component: SharedPacksScreen,
  AuthWall: SharedPackAuthWall,
});

export default function SharedPacksRoute() {
  // Wait for the server's flags before sending anyone away, so a cold start never bounces.
  const { enabled, resolved } = useResolvedFeatureFlag('enableSharedPacks');
  if (!resolved) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }
  if (!enabled) return <Redirect href="/" />;
  return <SignedInSharedPacks />;
}

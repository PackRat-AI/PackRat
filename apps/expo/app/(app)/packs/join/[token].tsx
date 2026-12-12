import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { withAuthWall } from 'expo-app/features/auth/hocs/withAuthWall';
import { SharedPackAuthWall } from 'expo-app/features/packs/screens/SharedPackAuthWall';
import { JoinSharedPackScreen } from 'expo-app/features/shared-packs/screens/JoinSharedPackScreen';
import { useResolvedFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

/**
 * A shared-pack invite link: `https://packratai.com/packs/join/{token}`. Signed-out visitors sign
 * in first and come back here, which then joins and opens the pack.
 */
const JoinRoute = withAuthWall({
  Component: JoinSharedPackScreen,
  AuthWall: SharedPackAuthWall,
});

export default function JoinSharedPackLinkRoute() {
  const { token } = useLocalSearchParams<{ token: string }>();
  // A cold start from the link has only the coded defaults until the server answers.
  const { enabled, resolved } = useResolvedFeatureFlag('enableSharedPacks');
  if (!token) return <Redirect href="/" />;
  if (!resolved) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }
  if (!enabled) return <Redirect href="/" />;
  return <JoinRoute token={token} />;
}

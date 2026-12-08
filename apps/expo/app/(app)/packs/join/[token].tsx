import { withAuthWall } from 'expo-app/features/auth/hocs/withAuthWall';
import { SharedPackAuthWall } from 'expo-app/features/packs/screens/SharedPackAuthWall';
import { JoinSharedPackScreen } from 'expo-app/features/shared-packs/screens/JoinSharedPackScreen';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { Redirect, useLocalSearchParams } from 'expo-router';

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
  const enabled = useFeatureFlag('enableSharedPacks');
  if (!token || !enabled) return <Redirect href="/" />;
  return <JoinRoute token={token} />;
}

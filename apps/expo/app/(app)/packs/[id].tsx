import { withAuthWall } from 'expo-app/features/auth/hocs/withAuthWall';
import { SharedPackAuthWall } from 'expo-app/features/packs/screens/SharedPackAuthWall';
import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * A shared pack link: `https://packratai.com/packs/{id}`. Opens the pack's
 * detail screen, which shows someone else's public pack read-only.
 */
const SharedPackRoute = withAuthWall({
  Component: ({ id }: { id: string }) => (
    <Redirect href={{ pathname: '/pack/[id]', params: { id } }} />
  ),
  AuthWall: SharedPackAuthWall,
});

export default function SharedPackLinkRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!id) return <Redirect href="/" />;
  return <SharedPackRoute id={id} />;
}

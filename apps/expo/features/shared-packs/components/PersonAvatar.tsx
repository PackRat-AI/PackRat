import { Text } from '@packrat/ui/src/text';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { initialsFor } from '../utils/format';

/** A round photo, or initials on a tonal circle when there is no photo or it fails to load. */
export function PersonAvatar({
  name,
  avatarUrl,
  size = 40,
  ringColor,
}: {
  name: string;
  avatarUrl: string | null;
  size?: number;
  /** A ring in the surface colour, so overlapping avatars read as separate people. */
  ringColor?: string;
}) {
  const { colors } = useColorScheme();
  const [failed, setFailed] = useState(false);
  const ring = ringColor ? { borderWidth: 2, borderColor: ringColor } : null;
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (avatarUrl && !failed) {
    return (
      <Image
        source={{ uri: avatarUrl }}
        style={[style, ring]}
        onError={() => setFailed(true)}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View
      style={[style, ring, { backgroundColor: colors.secondary }]}
      className="items-center justify-center"
    >
      <Text
        style={{ color: colors.secondaryForeground, fontSize: Math.round(size * 0.4) }}
        className="font-medium"
      >
        {initialsFor(name)}
      </Text>
    </View>
  );
}

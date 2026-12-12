import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { testIds } from 'expo-app/lib/testIds';
import { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';

const ROWS = Object.freeze(['a', 'b', 'c', 'd'] as const);

/** Card-shaped placeholders that pulse while the list loads. */
export function SharedPacksSkeleton() {
  const { colors } = useColorScheme();
  const opacity = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);

  const bone = { backgroundColor: colors.grey5 };
  return (
    <Animated.View testID={testIds.sharedPacks.skeleton} style={{ opacity }} className="px-4 pt-2">
      {ROWS.map((row) => (
        <View
          key={row}
          className="mb-2 flex-row gap-4 rounded-xl p-4"
          style={{ backgroundColor: colors.card }}
        >
          <View className="h-14 w-14 rounded-xl" style={bone} />
          <View className="flex-1 gap-2">
            <View className="h-4 w-3/5 rounded" style={bone} />
            <View className="h-3 w-2/5 rounded" style={bone} />
            <View className="h-3 w-4/5 rounded" style={bone} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

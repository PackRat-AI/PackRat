import { Text } from '@packrat/ui/src/text';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const ROWS = [0, 1, 2] as const;

/** Placeholder in the shape of the results, pulsing while the pack is checked. */
export function GapAnalysisSkeleton() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const pulse = useSharedValue(0.5);

  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [pulse]);

  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const block = { backgroundColor: colors.grey5 };

  return (
    <View testID={testIds.gapAnalysis.loading} accessibilityLiveRegion="polite">
      <Text variant="subhead" className="px-4 pb-4 pt-2 text-muted-foreground">
        {t('gapAnalysis.checking')}
      </Text>
      <Animated.View style={style} className="px-4">
        <View className="mb-6 gap-2 rounded-xl p-4" style={{ backgroundColor: colors.card }}>
          <View className="h-4 w-full rounded" style={block} />
          <View className="h-4 w-2/3 rounded" style={block} />
        </View>
        <View className="mb-3 h-4 w-24 rounded" style={block} />
        {ROWS.map((row) => (
          <View
            key={row}
            className="mb-2 flex-row gap-4 rounded-xl p-4"
            style={{ backgroundColor: colors.card }}
          >
            <View className="h-14 w-14 rounded-xl" style={block} />
            <View className="flex-1 gap-2">
              <View className="h-3 w-20 rounded" style={block} />
              <View className="h-4 w-4/5 rounded" style={block} />
              <View className="h-3 w-full rounded" style={block} />
            </View>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

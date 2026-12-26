import { isFunction, isString } from '@packrat/guards';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { type NativeStackHeaderProps, useRoute } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTopAppBarScrollValue } from './scroll';

/** MD3 small top app bar / collapsed large top app bar height. */
export const TOP_APP_BAR_HEIGHT = 64;
/** MD3 large top app bar expanded height (152dp) less the collapsed bar it sits under. */
export const LARGE_TITLE_HEIGHT = 152 - TOP_APP_BAR_HEIGHT;

const LIFT_DURATION_MS = 200;

export type AppBarAndroidProps = NativeStackHeaderProps & {
  /** `large` collapses a title that the screen draws at the top of its content (`TopAppBarLargeTitle`). */
  variant?: 'small' | 'large';
};

/**
 * Material 3 top app bar for Android stack screens.
 *
 * - Small: 64dp bar, title in title-large type.
 * - Large: the same bar with its title hidden while the screen's large title is in view; once that
 *   title has scrolled up under the bar, the bar's own title fades in — MD3's exit-until-collapsed.
 *
 * The container is surface at rest and surfaceContainer once content scrolls under it, which is
 * how MD3 expresses elevation on a top app bar (a colour change, no shadow).
 */
export function AppBarAndroid({
  back,
  options,
  route,
  navigation,
  variant = 'small',
}: AppBarAndroidProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const scroll = useTopAppBarScrollValue(route.key);
  const isLarge = variant === 'large';
  const transparent = options.headerTransparent === true;
  const tintColor = isString(options.headerTintColor) ? options.headerTintColor : colors.foreground;
  const canGoBack = back !== undefined;
  const showBack = canGoBack && options.headerBackVisible !== false;

  const containerStyle = useLiftedContainerStyle({
    routeKey: route.key,
    threshold: isLarge ? LARGE_TITLE_HEIGHT : 0,
    transparent,
  });

  const titleStyle = useAnimatedStyle(() => ({
    opacity: isLarge
      ? interpolate(
          scroll.get(),
          [LARGE_TITLE_HEIGHT - 36, LARGE_TITLE_HEIGHT - 8],
          [0, 1],
          'clamp',
        )
      : 1,
  }));

  const titleText = isString(options.headerTitle) ? options.headerTitle : options.title;

  return (
    <Animated.View style={[{ paddingTop: insets.top }, containerStyle]}>
      <View style={styles.row}>
        {options.headerLeft
          ? options.headerLeft({ tintColor, canGoBack, label: back?.title, href: back?.href })
          : showBack && (
              <Pressable
                onPress={() => navigation.goBack()}
                style={styles.iconButton}
                accessibilityRole="button"
                accessibilityLabel={t('common.back')}
                android_ripple={{ borderless: true, radius: 20, color: colors.grey5 }}
              >
                <Icon
                  name="arrow-left"
                  size={24}
                  color={tintColor}
                  materialIcon={{ name: 'arrow-back', type: 'MaterialIcons' }}
                />
              </Pressable>
            )}
        <Animated.View style={[styles.titleSlot, titleStyle]} accessibilityElementsHidden={isLarge}>
          {isFunction(options.headerTitle) ? (
            options.headerTitle({ children: titleText ?? '', tintColor })
          ) : (
            <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
              {titleText}
            </Text>
          )}
        </Animated.View>
        <View style={styles.actions}>{options.headerRight?.({ tintColor, canGoBack })}</View>
      </View>
    </Animated.View>
  );
}

/**
 * Surface at rest, surfaceContainer once content has scrolled `threshold` past the top: MD3's
 * on-scroll elevation for a top app bar and anything pinned to it.
 */
function useLiftedContainerStyle({
  routeKey,
  threshold,
  transparent = false,
}: {
  routeKey: string;
  threshold: number;
  transparent?: boolean;
}) {
  const { colors } = useColorScheme();
  const scroll = useTopAppBarScrollValue(routeKey);
  const lifted = useDerivedValue(() =>
    withTiming(scroll.get() > threshold ? 1 : 0, { duration: LIFT_DURATION_MS }),
  );
  const surface = colors.background;
  const surfaceContainer = colors.popover;
  return useAnimatedStyle(() => ({
    backgroundColor: transparent
      ? 'transparent'
      : interpolateColor(lifted.get(), [0, 1], [surface, surfaceContainer]),
  }));
}

/**
 * Controls pinned under the top app bar (filter chips, a segmented switcher). It is an overlay
 * laid over the top of the screen's list, not part of the list: it sits just below the large title,
 * moves up with it as the list scrolls, then stays under the bar and takes the bar's on-scroll
 * colour so the two read as one surface. `pinsAt` is the scroll offset where it pins (the large
 * title's height by default).
 *
 * Being outside the list keeps it a plain view in the native hierarchy, so taps and horizontal chip
 * scrolling work at any scroll depth — a FlatList sticky cell on Android drops both.
 */
export function TopAppBarPinnedAndroid({
  children,
  pinsAt = LARGE_TITLE_HEIGHT,
  onHeightChange,
}: {
  children: ReactNode;
  pinsAt?: number;
  onHeightChange?: (height: number) => void;
}) {
  const route = useRoute();
  const scroll = useTopAppBarScrollValue(route.key);
  const containerStyle = useLiftedContainerStyle({ routeKey: route.key, threshold: pinsAt });
  // Positioned with `top`, a layout prop, rather than a transform: Reanimated applies transforms to
  // the native view only, and RN's Pressable checks touches against the shadow tree's layout, so a
  // transformed row would drop taps on its JS touchables wherever the two disagree.
  const positionStyle = useAnimatedStyle(() => ({
    top: Math.max(pinsAt - scroll.get(), 0),
  }));
  return (
    <Animated.View
      style={[styles.pinned, containerStyle, positionStyle]}
      onLayout={(event) => onHeightChange?.(event.nativeEvent.layout.height)}
    >
      {children}
    </Animated.View>
  );
}

/**
 * The expanded title of an MD3 large top app bar. Render it as the first thing in the screen's
 * scroll content; it scrolls up under the collapsed bar, which then shows the title itself.
 * `spaceBelow` reserves room for a `TopAppBarPinned` row laid over the content under it.
 */
export function TopAppBarLargeTitleAndroid({
  title,
  spaceBelow = 0,
}: {
  title?: string;
  spaceBelow?: number;
}) {
  const { colors } = useColorScheme();
  return (
    <View style={{ paddingBottom: spaceBelow }}>
      <View style={styles.largeTitleRow} accessibilityRole="header">
        <Text style={[styles.largeTitle, { color: colors.foreground }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    height: TOP_APP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // MD3 title inset: 16dp from the edge, or 12dp after the 48dp navigation icon box.
  titleSlot: { flex: 1, marginStart: 12, justifyContent: 'center' },
  // Title large: 22/28.
  title: { fontSize: 22, lineHeight: 28, fontWeight: '400', letterSpacing: 0 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  pinned: { position: 'absolute', top: 0, left: 0, right: 0 },
  largeTitleRow: {
    minHeight: LARGE_TITLE_HEIGHT,
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  // Headline medium: 28/36.
  largeTitle: { fontSize: 28, lineHeight: 36, fontWeight: '400', letterSpacing: 0 },
});

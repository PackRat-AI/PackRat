import type { NativeStackHeaderProps } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { AppBarAndroid, TopAppBarLargeTitleAndroid, TopAppBarPinnedAndroid } from './AppBarAndroid';

export { type TopAppBarScrollProps, useTopAppBarScroll } from './scroll';

type HeaderProps = NativeStackHeaderProps;

const renderSmallAppBar = (props: HeaderProps) => <AppBarAndroid {...props} variant="small" />;
const renderLargeAppBar = (props: HeaderProps) => <AppBarAndroid {...props} variant="large" />;

/**
 * Stack `screenOptions` that give every Android screen an MD3 small top app bar. Spread into each
 * Stack navigator's `screenOptions`; empty on other platforms, which keep the native header.
 */
export const TOP_APP_BAR_SCREEN_OPTIONS = Object.freeze(
  Platform.OS === 'android' ? { header: renderSmallAppBar } : {},
);

/**
 * Stack.Screen options for a large-title screen:
 * - iOS:     native headerLargeTitle (collapses on scroll automatically)
 * - Android: MD3 large top app bar. The screen must also render `<TopAppBarLargeTitle />` at the
 *            top of its scroll content and spread `useTopAppBarScroll()` onto that scroll view.
 *
 * Usage:
 *   <Stack.Screen options={{ ...getAppBarOptions(), title: 'Dashboard' }} />
 */
export function getAppBarOptions() {
  if (Platform.OS !== 'android') {
    return {
      headerLargeTitle: true,
      headerBackButtonDisplayMode: 'minimal' as const,
    };
  }

  return {
    header: renderLargeAppBar,
    headerShown: true,
  };
}

/** The expanded title of a large top app bar, drawn in the screen's scroll content. Android only. */
export function TopAppBarLargeTitle({ title }: { title?: string }) {
  if (Platform.OS !== 'android') return null;
  return <TopAppBarLargeTitleAndroid title={title} />;
}

/**
 * Filter chips / segmented switcher pinned under the top app bar on Android (see
 * `TopAppBarPinnedAndroid`). Renders its children unchanged elsewhere.
 */
export function TopAppBarPinned({ children, pinsAt }: { children: ReactNode; pinsAt?: number }) {
  if (Platform.OS !== 'android') return <>{children}</>;
  return <TopAppBarPinnedAndroid pinsAt={pinsAt}>{children}</TopAppBarPinnedAndroid>;
}

/**
 * A FlatList can only make whole cells sticky, and its header is one cell. To put the large title
 * above pinned controls, Android lists carry this marker as their first item and render the
 * controls for it: header = title (index 0, scrolls away), marker = controls (index 1, sticky).
 */
export const PINNED_ROW = Object.freeze({ pinnedRow: true } as const);
export type PinnedRow = typeof PINNED_ROW;

export const isPinnedRow = (item: unknown): item is PinnedRow => item === PINNED_ROW;

/** Android: the list's data with the pinned-row marker in front. Elsewhere: the data unchanged. */
export function withPinnedRow<T>(
  data: readonly T[] | undefined | null,
): ReadonlyArray<T | PinnedRow> {
  const items = data ?? [];
  return Platform.OS === 'android' ? [PINNED_ROW, ...items] : items;
}

/** `stickyHeaderIndices` for a list built with `withPinnedRow`; iOS keeps its sticky header. */
export const PINNED_ROW_STICKY_INDICES: number[] = Platform.OS === 'android' ? [1] : [0];

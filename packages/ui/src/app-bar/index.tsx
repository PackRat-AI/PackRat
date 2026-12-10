import type { NativeStackHeaderProps } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { Platform } from 'react-native';
import {
  AppBarAndroid,
  LARGE_TITLE_HEIGHT,
  TopAppBarLargeTitleAndroid,
  TopAppBarPinnedAndroid,
} from './AppBarAndroid';

export {
  type TopAppBarScrollProps,
  useTopAppBarAnimatedScroll,
  useTopAppBarScroll,
} from './scroll';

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

/**
 * The expanded title of a large top app bar, drawn in the screen's scroll content. Android only.
 * `spaceBelow` reserves room for a `TopAppBarPinned` row (pass `useTopAppBarPinnedRow().height`).
 */
export function TopAppBarLargeTitle({
  title,
  spaceBelow,
}: {
  title?: string;
  spaceBelow?: number;
}) {
  if (Platform.OS !== 'android') return null;
  return <TopAppBarLargeTitleAndroid title={title} spaceBelow={spaceBelow} />;
}

/**
 * Filter chips / segmented switcher pinned under the top app bar on Android (see
 * `TopAppBarPinnedAndroid`). Render it after the list, in a `flex-1` view that holds both, and
 * scroll the list with `useTopAppBarAnimatedScroll`. Renders nothing elsewhere: iOS keeps the
 * controls in the list's sticky header.
 */
export function TopAppBarPinned({
  children,
  pinsAt,
  onHeightChange,
}: {
  children: ReactNode;
  pinsAt?: number;
  onHeightChange?: (height: number) => void;
}) {
  if (Platform.OS !== 'android') return null;
  return (
    <TopAppBarPinnedAndroid pinsAt={pinsAt} onHeightChange={onHeightChange}>
      {children}
    </TopAppBarPinnedAndroid>
  );
}

/**
 * The measured height of a screen's `TopAppBarPinned` row, to reserve under the large title, and
 * `progressViewOffset` for the list's pull-to-refresh spinner so it appears below the pinned row
 * instead of sliding under it.
 */
export function useTopAppBarPinnedRow() {
  const [height, setHeight] = useState(0);
  const progressViewOffset = Platform.OS === 'android' ? LARGE_TITLE_HEIGHT + height : undefined;
  return { height, onHeightChange: setHeight, progressViewOffset };
}

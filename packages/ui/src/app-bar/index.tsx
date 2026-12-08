import type { NativeStackHeaderProps } from 'expo-router';
import { Platform } from 'react-native';
import { AppBarAndroid, TopAppBarLargeTitleAndroid } from './AppBarAndroid';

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

import { useRoute } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Platform } from 'react-native';
import { makeMutable, type SharedValue } from 'react-native-reanimated';

/**
 * Vertical scroll offset of each screen's content, keyed by navigation route key. The screen
 * writes it (`useTopAppBarScroll`), its top app bar reads it (`getTopAppBarScroll`) — the header
 * is rendered by the navigator, outside the screen tree, so a context cannot reach it.
 */
const offsets = new Map<string, SharedValue<number>>();

export function getTopAppBarScroll(routeKey: string): SharedValue<number> {
  let offset = offsets.get(routeKey);
  if (!offset) {
    offset = makeMutable(0);
    offsets.set(routeKey, offset);
  }
  return offset;
}

type ScrollHandler = (event: NativeSyntheticEvent<NativeScrollEvent>) => void;

export type TopAppBarScrollProps = {
  onScroll?: ScrollHandler;
  scrollEventThrottle?: number;
};

/**
 * Spread onto the screen's main ScrollView / FlatList / FlashList so the Android top app bar can
 * react to scrolling: a large bar collapses its title into the bar, and every bar takes the MD3
 * on-scroll container colour once content passes under it. Pass an existing `onScroll` to keep it.
 * No-op outside Android.
 */
export function useTopAppBarScroll(onScroll?: ScrollHandler): TopAppBarScrollProps {
  const route = useRoute();
  const routeKey = route.key;

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    return () => {
      offsets.get(routeKey)?.set(0);
      offsets.delete(routeKey);
    };
  }, [routeKey]);

  const handleScroll = useCallback<ScrollHandler>(
    (event) => {
      getTopAppBarScroll(routeKey).set(event.nativeEvent.contentOffset.y);
      onScroll?.(event);
    },
    [routeKey, onScroll],
  );

  if (Platform.OS !== 'android') return onScroll ? { onScroll } : {};
  return { onScroll: handleScroll, scrollEventThrottle: 16 };
}

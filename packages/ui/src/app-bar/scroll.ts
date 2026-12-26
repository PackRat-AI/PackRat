import { useRoute } from 'expo-router';
import { useCallback, useEffect } from 'react';
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
} from 'react-native';
import {
  makeMutable,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';

/**
 * Vertical scroll offset of each screen's content, keyed by navigation route key. The screen
 * writes it (`useTopAppBarScroll`), its top app bar and pinned rows read it
 * (`useTopAppBarScrollValue`) — the header is rendered by the navigator, outside the screen tree,
 * so a context cannot reach it.
 *
 * Entries are reference-counted by every mounted reader and writer and dropped only once none is
 * left. The screen can remount while its header stays up; deleting on the screen's unmount alone
 * would leave the header animating a value nothing writes to any more.
 */
const offsets = new Map<string, { value: SharedValue<number>; users: number }>();

function entryFor(routeKey: string) {
  let entry = offsets.get(routeKey);
  if (!entry) {
    entry = { value: makeMutable(0), users: 0 };
    offsets.set(routeKey, entry);
  }
  return entry;
}

/** The route's scroll offset, kept alive for as long as the calling component is mounted. */
export function useTopAppBarScrollValue(routeKey: string): SharedValue<number> {
  useEffect(() => {
    const entry = entryFor(routeKey);
    entry.users += 1;
    return () => {
      entry.users -= 1;
      // Deferred so a remount in the same commit re-acquires the entry before it is dropped.
      setTimeout(() => {
        if (entry.users === 0 && offsets.get(routeKey) === entry) offsets.delete(routeKey);
      }, 0);
    };
  }, [routeKey]);
  return entryFor(routeKey).value;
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
  const offset = useTopAppBarScrollValue(route.key);

  const handleScroll = useCallback<ScrollHandler>(
    (event) => {
      offset.set(event.nativeEvent.contentOffset.y);
      onScroll?.(event);
    },
    [offset, onScroll],
  );

  if (Platform.OS !== 'android') return onScroll ? { onScroll } : {};
  return { onScroll: handleScroll, scrollEventThrottle: 16 };
}

/**
 * `useTopAppBarScroll` for a Reanimated `Animated.FlatList` / `Animated.ScrollView`: the offset is
 * written on the UI thread, so a `TopAppBarPinned` row tracks the content frame by frame instead
 * of trailing it. Use it on any screen with a pinned row. No-op outside Android.
 */
export function useTopAppBarAnimatedScroll() {
  const route = useRoute();
  const offset = useTopAppBarScrollValue(route.key);
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      offset.set(event.contentOffset.y);
    },
  });

  // A freshly mounted list starts at the top, whatever the header last saw.
  useEffect(() => {
    offset.set(0);
  }, [offset]);

  // When the content shrinks (a filter or tab switch, a list emptying while it loads) Android
  // clamps the scroll position without a scroll event, leaving the bar and pinned row behind.
  // Clamp the stored offset the same way, on the UI thread so it is ordered with scroll writes.
  useAnimatedReaction(
    () => Math.max(contentHeight.get() - viewportHeight.get(), 0),
    (max) => {
      if (offset.get() > max) offset.set(max);
    },
    [offset],
  );
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => viewportHeight.set(event.nativeEvent.layout.height),
    [viewportHeight],
  );
  const onContentSizeChange = useCallback(
    (_width: number, height: number) => contentHeight.set(height),
    [contentHeight],
  );

  if (Platform.OS !== 'android') return {};
  return {
    onScroll,
    scrollEventThrottle: 16,
    onLayout,
    onContentSizeChange,
    // The pinned row lies over the top of the list, where it would cover the scroll indicator.
    showsVerticalScrollIndicator: false,
  };
}

import {
  getAppBarOptions,
  isPinnedRow,
  TopAppBarLargeTitle,
  TopAppBarPinned,
  useTopAppBarScroll,
  withPinnedRow,
} from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { SearchOverlay } from '@packrat/ui/src/search-overlay';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { Icon } from 'expo-app/components/Icon';
import { useUnreadTripIds } from 'expo-app/features/trail-conditions/hooks/useTrailReportAlerts';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Link, Stack, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TripCard } from '../components/TripCard';
import { useTrips, useUnreadTripWeatherAlerts } from '../hooks';
import type { Trip } from '../types';
import { splitTripsByTiming } from '../utils/tripDateUtils';

/** The Trips app bar: Trip Stats and Trail Conditions when they are open, then New Trip. */
function TripsHeaderActions() {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const enableTripStats = useFeatureFlag('enableTripStats');
  const enableTrailConditions = useFeatureFlag('enableTrailConditions');
  return (
    <View className="flex-row items-center">
      {enableTripStats ? (
        <Link href="/trip-stats" asChild>
          <Pressable
            testID={testIds.trips.statsBtn}
            accessibilityRole="button"
            accessibilityLabel={t('tripStats.title')}
            hitSlop={8}
            className="mx-2"
          >
            <Icon name="chart-bar" color={colors.foreground} />
          </Pressable>
        </Link>
      ) : null}
      {enableTrailConditions ? (
        <Link href="/trail-conditions" asChild>
          <Pressable
            testID={testIds.trips.trailConditionsBtn}
            accessibilityRole="button"
            accessibilityLabel={t('trips.trailConditions')}
            hitSlop={8}
            className="mx-2"
          >
            <Icon name="hiking" color={colors.foreground} />
          </Pressable>
        </Link>
      ) : null}
      <Link href="/trip/new" asChild>
        <Pressable
          testID={testIds.trips.createBtn}
          accessibilityRole="button"
          accessibilityLabel={t('trips.createNewTrip')}
          hitSlop={8}
          className="mx-2"
        >
          <Icon name="plus" color={colors.foreground} />
        </Pressable>
      </Link>
    </View>
  );
}

export function TripsListScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const trips = useTrips();
  const unreadTripIds = useUnreadTripIds();
  const unreadWeatherTripIds = useUnreadTripWeatherAlerts();
  const [searchValue, setSearchValue] = useState('');
  const [timing, setTiming] = useState<'upcoming' | 'past'>('upcoming');
  const { upcoming, past } = useMemo(() => splitTripsByTiming({ trips }), [trips]);
  const visibleTrips = timing === 'upcoming' ? upcoming : past;

  const filteredTrips = useMemo(() => {
    const trimmed = searchValue.trim();
    if (!trimmed) return trips;
    const lower = trimmed.toLowerCase();
    return trips.filter(
      (trip) =>
        trip.name.toLowerCase().includes(lower) ||
        (trip.description ?? '').toLowerCase().includes(lower) ||
        (trip.location?.name ?? '').toLowerCase().includes(lower),
    );
  }, [trips, searchValue]);

  const handleTripPress = useCallback(
    (trip: Trip) => {
      router.push({ pathname: '/trip/[id]', params: { id: trip.id } });
    },
    [router],
  );

  const handleCreateTrip = () => {
    router.push({ pathname: '/trip/new' });
  };

  const renderEmptyState = () => {
    if (searchValue.trim() && trips.length > 0) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <Text className="text-center text-muted-foreground">{t('trips.noSearchResults')}</Text>
        </View>
      );
    }
    return (
      <View className="flex-1 items-center justify-center p-8">
        <View className="mb-4 rounded-full bg-muted p-4">
          <Icon name="map-outline" size={32} color="text-muted-foreground" />
        </View>
        <Text className="mb-1 text-lg font-medium text-foreground">
          {trips.length === 0
            ? t('trips.noTripsFound')
            : timing === 'upcoming'
              ? t('trips.noUpcomingTrips')
              : t('trips.noPastTrips')}
        </Text>
        <Text className="mb-6 text-center text-muted-foreground">
          {trips.length === 0
            ? t('trips.noTripsYet')
            : timing === 'upcoming'
              ? t('trips.noUpcomingTripsDesc')
              : t('trips.noPastTripsDesc')}
        </Text>
        {timing === 'past' && trips.length > 0 ? null : (
          <Button
            testID={testIds.trips.emptyCreateBtn}
            accessibilityLabel={testIds.trips.emptyCreateBtn}
            onPress={handleCreateTrip}
            label={t('trips.createNewTrip')}
          />
        )}
      </View>
    );
  };

  const renderSearchContent = () => {
    const isSearching = searchValue.trim().length > 0;

    if (!isSearching) {
      return (
        <View className="flex-1 items-center justify-center p-4">
          <Text className="text-muted-foreground">{t('trips.searchTrips')}</Text>
        </View>
      );
    }

    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <View className="px-4 pt-2">
          {filteredTrips.length > 0 && (
            <Text className="text-xs text-muted-foreground">
              {filteredTrips.length}{' '}
              {filteredTrips.length === 1 ? t('trips.result') : t('trips.results')}
            </Text>
          )}
        </View>

        {filteredTrips.map((trip: Trip) => (
          <View className="px-4 pt-4" key={trip.id}>
            <TripCard
              trip={trip}
              onPress={handleTripPress}
              hasUnreadReport={unreadTripIds.has(trip.id)}
              hasUnreadWeatherAlert={unreadWeatherTripIds.has(trip.id)}
            />
          </View>
        ))}

        {filteredTrips.length === 0 && (
          <View className="flex-1 items-center justify-center p-8">
            <View className="mb-4 rounded-full bg-muted p-4">
              <Icon name="magnify" size={32} color="text-muted-foreground" />
            </View>
            <Text className="mb-1 text-lg font-medium text-foreground">
              {t('trips.noTripsFound')}
            </Text>
            <Text className="text-center text-muted-foreground">{t('trips.noSearchResults')}</Text>
          </View>
        )}
      </ScrollView>
    );
  };

  const timingSegments =
    trips.length > 0 ? (
      // Android pins this under the top app bar, so it carries its own bottom spacing there.
      <View className={Platform.OS === 'android' ? 'px-4 pt-3 pb-2' : 'px-4 pt-3'}>
        <SegmentedControl
          testID={testIds.trips.timingSegments}
          values={[t('trips.upcoming'), t('trips.past')]}
          selectedIndex={timing === 'upcoming' ? 0 : 1}
          onIndexChange={(index) => setTiming(index === 0 ? 'upcoming' : 'past')}
        />
      </View>
    ) : null;

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('trips.trips'),
          headerBackVisible: false,
          headerRight: () => <TripsHeaderActions />,
        }}
      />
      <SearchOverlay
        placeholder={t('trips.searchPlaceholder')}
        value={searchValue}
        onChangeText={setSearchValue}
        androidHeaderRightActions={<TripsHeaderActions />}
      >
        {renderSearchContent()}
      </SearchOverlay>

      <FlatList
        data={withPinnedRow(visibleTrips)}
        keyExtractor={(item) => (isPinnedRow(item) ? 'pinned-timing' : item.id)}
        // Android: the large title scrolls away, then the segments pin under the top app bar.
        stickyHeaderIndices={Platform.OS === 'android' ? [1] : undefined}
        // Android clips cells by their unscrolled position, which detaches the pinned row (and its
        // taps) once its original slot leaves the screen.
        removeClippedSubviews={false}
        {...appBarScroll}
        ListHeaderComponent={
          Platform.OS === 'android' ? (
            <TopAppBarLargeTitle title={t('trips.trips')} />
          ) : (
            (timingSegments ?? undefined)
          )
        }
        contentInsetAdjustmentBehavior="automatic"
        renderItem={({ item }) => {
          if (isPinnedRow(item)) return <TopAppBarPinned>{timingSegments}</TopAppBarPinned>;
          return (
            <View className="px-4 pt-4">
              <TripCard
                trip={item}
                onPress={handleTripPress}
                hasUnreadReport={unreadTripIds.has(item.id)}
                hasUnreadWeatherAlert={unreadWeatherTripIds.has(item.id)}
                showUpcomingStatus={timing === 'upcoming'}
              />
            </View>
          );
        }}
        // On Android the pinned row keeps the list non-empty, so the empty state is the footer.
        ListEmptyComponent={renderEmptyState()}
        ListFooterComponent={
          <>
            {Platform.OS === 'android' && visibleTrips.length === 0 && renderEmptyState()}
            <AndroidTabBarInsetFix />
          </>
        }
        ListFooterComponentStyle={Platform.OS === 'android' ? { flexGrow: 1 } : undefined}
        contentContainerStyle={{ flexGrow: 1 }}
      />
    </SafeAreaView>
  );
}

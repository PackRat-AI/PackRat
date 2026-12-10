import { makeEnumGuard } from '@packrat/guards';
import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { SearchOverlay } from '@packrat/ui/src/search-overlay';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { Icon } from 'expo-app/components/Icon';
import { useUnreadTripIds } from 'expo-app/features/trail-conditions/hooks/useTrailReportAlerts';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Link, Stack, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TripCard } from '../components/TripCard';
import { useTrips, useUnreadTripWeatherAlerts } from '../hooks';
import type { Trip } from '../types';
import { splitTripsByTiming } from '../utils/tripDateUtils';

const TIMING_FILTERS = Object.freeze(['all', 'upcoming', 'past'] as const);
type TimingFilter = (typeof TIMING_FILTERS)[number];
const isTimingFilter = makeEnumGuard(TIMING_FILTERS);

/**
 * The Trips app bar: Trip Stats and Trail Conditions when they are open, a filter menu, then New
 * Trip. The filter replaces an Upcoming / Past switch, the way Calendar and Gmail filter from the
 * bar and show everything by default.
 */
function TripsHeaderActions({
  filter,
  onFilterChange,
}: {
  filter: TimingFilter;
  onFilterChange: (filter: TimingFilter) => void;
}) {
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
      <DropdownMenu
        items={TIMING_FILTERS.map((value) =>
          createDropdownItem({
            actionKey: value,
            title:
              value === 'all'
                ? t('trips.allTrips')
                : value === 'upcoming'
                  ? t('trips.upcoming')
                  : t('trips.past'),
            state: { checked: filter === value },
          }),
        )}
        onItemPress={(item) => {
          if (isTimingFilter(item.actionKey)) onFilterChange(item.actionKey);
        }}
      >
        <View
          testID={testIds.trips.filterBtn}
          accessibilityRole="button"
          accessibilityLabel={t('trips.filterTrips')}
          className="mx-2"
        >
          <Icon
            name={filter === 'all' ? 'filter-variant' : 'filter-variant-plus'}
            color={filter === 'all' ? colors.foreground : colors.primary}
          />
        </View>
      </DropdownMenu>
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
  const [timing, setTiming] = useState<TimingFilter>('all');
  const { upcoming, past } = useMemo(() => splitTripsByTiming({ trips }), [trips]);
  // Everything by default: the next trip first, then trips already done, most recent first.
  const visibleTrips =
    timing === 'upcoming' ? upcoming : timing === 'past' ? past : [...upcoming, ...past];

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

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('trips.trips'),
          headerBackVisible: false,
          headerRight: () => <TripsHeaderActions filter={timing} onFilterChange={setTiming} />,
        }}
      />
      <SearchOverlay
        placeholder={t('trips.searchPlaceholder')}
        value={searchValue}
        onChangeText={setSearchValue}
        androidHeaderRightActions={
          <TripsHeaderActions filter={timing} onFilterChange={setTiming} />
        }
      >
        {renderSearchContent()}
      </SearchOverlay>

      <FlatList
        data={visibleTrips}
        keyExtractor={(trip) => trip.id}
        {...appBarScroll}
        ListHeaderComponent={<TopAppBarLargeTitle title={t('trips.trips')} />}
        contentInsetAdjustmentBehavior="automatic"
        renderItem={({ item: trip }) => (
          <View className="px-4 pt-4">
            <TripCard
              trip={trip}
              onPress={handleTripPress}
              hasUnreadReport={unreadTripIds.has(trip.id)}
              hasUnreadWeatherAlert={unreadWeatherTripIds.has(trip.id)}
            />
          </View>
        )}
        ListEmptyComponent={renderEmptyState()}
        ListFooterComponent={<AndroidTabBarInsetFix />}
        contentContainerStyle={{ flexGrow: 1 }}
      />
    </SafeAreaView>
  );
}

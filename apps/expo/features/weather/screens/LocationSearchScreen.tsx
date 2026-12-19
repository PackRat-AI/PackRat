import { showAlert } from '@packrat/ui/src/alert-host';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { safeJsonParse, safeJsonStringify } from '@packrat/utils';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { EmptyState, ListRow, SectionHeader } from 'expo-app/components/md3';
import { registerForPushIfNeeded } from 'expo-app/features/notifications/lib/pushRegistration';
import { PlaceSearchHeader } from 'expo-app/features/packs/components/DestinationSearchView';
import AsyncStorage from 'expo-app/lib/asyncStorage';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { openPermissionSettings } from 'expo-app/lib/utils/openPermissionSettings';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useSetAtom } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDebouncedCallback } from 'use-debounce';
import { notificationsBlockedNoticeAtom } from '../atoms/watchNoticeAtoms';
import { useLocationSearch, useLocations, useWatchMutations } from '../hooks';
import type { LocationSearchResult } from '../types';

const RECENT_SEARCHES_KEY = 'packrat_recent_location_searches';
const MAX_RECENT_SEARCHES = 5;
const LOCATION_TIMEOUT_MS = 15_000;

/**
 * Weather's place search, in the same MD3 full-screen search view as the chat and season
 * suggestions: back arrow and input on top, then your current location and recent searches until
 * you type, then matches. A row opens the forecast (or, from the watch list, watches the place);
 * its trailing button saves it to your locations.
 */
export default function LocationSearchScreen() {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const { isLoading, results, error, search, addSearchResult, searchByCoordinates } =
    useLocationSearch();
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [busyLocationId, setBusyLocationId] = useState<number | null>(null);
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  // `mode=watch` is the watch list's add flow: choosing a place watches it.
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const isWatchMode = mode === 'watch';
  const showNotificationsBlockedOnReturn = useSetAtom(notificationsBlockedNoticeAtom);
  const snackbar = useRef<SnackbarHandle>(null);
  const { locationsState } = useLocations();
  const { watch } = useWatchMutations();
  const savedIds = new Set(
    locationsState.state === 'hasData' ? locationsState.data.map((l) => l.id) : [],
  );

  useEffect(() => {
    const loadRecentSearches = async () => {
      try {
        const stored = await AsyncStorage.getItem(RECENT_SEARCHES_KEY);
        if (stored) setRecentSearches(safeJsonParse<string[]>(stored, { strict: true }));
      } catch (err) {
        Sentry.captureException(err, {
          tags: { feature: 'weather', action: 'loadRecentSearches' },
        });
      }
    };
    void loadRecentSearches();
  }, []);

  // Latest list and a write queue, so overlapping saves neither drop a term nor persist out of order.
  const recentSearchesRef = useRef<string[]>([]);
  recentSearchesRef.current = recentSearches;
  const recentWrite = useRef<Promise<void>>(Promise.resolve());

  const saveToRecentSearches = async (searchTerm: string) => {
    const updated = [
      searchTerm,
      ...recentSearchesRef.current.filter((term) => term !== searchTerm),
    ].slice(0, MAX_RECENT_SEARCHES);
    recentSearchesRef.current = updated;
    setRecentSearches(updated);
    const write = recentWrite.current.then(() =>
      AsyncStorage.setItem(RECENT_SEARCHES_KEY, safeJsonStringify(updated)),
    );
    recentWrite.current = write.catch(() => undefined);
    try {
      await write;
    } catch (err) {
      Sentry.captureException(err, {
        tags: { feature: 'weather', action: 'saveToRecentSearches' },
        extra: { searchTerm },
      });
    }
  };

  const debouncedSearch = useDebouncedCallback((text: string) => {
    search(text);
  }, 500);

  const handleQueryChange = (text: string) => {
    setQuery(text);
    debouncedSearch(text);
  };

  const handleAddLocation = async (location: LocationSearchResult) => {
    setBusyLocationId(location.id);
    try {
      const success = await addSearchResult(location);
      if (success) {
        void saveToRecentSearches(location.name);
        snackbar.current?.show({
          message: t('weather.addedToLocations', { name: location.name }),
        });
      } else {
        showAlert({ title: t('common.error'), message: t('weather.errorAddingLocation') });
      }
    } catch (err) {
      Sentry.captureException(err, {
        tags: { feature: 'weather', action: 'handleAddLocation' },
        extra: { locationId: location.id, locationName: location.name },
      });
      showAlert({ title: t('common.error'), message: t('weather.unexpectedError') });
    } finally {
      setBusyLocationId(null);
    }
  };

  const handleViewLocationDetails = (location: LocationSearchResult) => {
    void saveToRecentSearches(location.name);
    router.push({ pathname: '/weather/[id]', params: { id: location.id.toString() } });
  };

  const handleWatchLocation = async (location: LocationSearchResult) => {
    setBusyLocationId(location.id);
    try {
      await watch.mutateAsync(location);
      router.back();
      if ((await registerForPushIfNeeded()) === 'blocked') showNotificationsBlockedOnReturn(true);
    } catch {
      snackbar.current?.show({ message: t('weather.watchFailed', { name: location.name }) });
    } finally {
      setBusyLocationId(null);
    }
  };

  const handleUseDeviceLocation = async () => {
    Keyboard.dismiss();
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      showAlert({
        title: t('weather.permissionDenied'),
        message: t('weather.permissionDeniedMessage'),
        buttons: [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('weather.openSettings'), onPress: () => void openPermissionSettings('app') },
        ],
      });
      return;
    }

    setIsGettingLocation(true);
    try {
      const position = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Location request timed out')), LOCATION_TIMEOUT_MS),
        ),
      ]);
      setQuery('');
      await searchByCoordinates({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });
    } catch (err) {
      const timedOut = err instanceof Error && err.message === 'Location request timed out';
      if (!timedOut) {
        Sentry.captureException(err, {
          tags: { feature: 'weather', action: 'useDeviceLocation' },
        });
      }
      showAlert({
        title: timedOut ? t('weather.locationTimeout') : t('weather.locationError'),
        message: timedOut ? t('weather.locationTimeoutMessage') : t('weather.locationErrorMessage'),
      });
    } finally {
      setIsGettingLocation(false);
    }
  };

  const handleRecentSearchPress = (term: string) => {
    handleQueryChange(term);
    Keyboard.dismiss();
  };

  const renderResultItem = ({ item }: { item: LocationSearchResult }) => {
    const isSaved = savedIds.has(item.id);
    const isBusy = busyLocationId === item.id;
    const subtitle = [item.region, item.country].filter(Boolean).join(', ');
    return (
      <ListRow
        icon="map-marker-outline"
        title={item.name}
        supporting={subtitle || null}
        onPress={() => (isWatchMode ? handleWatchLocation(item) : handleViewLocationDetails(item))}
        disabled={isBusy}
        testID={testIds.weather.location(item.id)}
        trailing={
          isBusy ? (
            <View className="h-12 w-12 items-center justify-center">
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : isWatchMode ? null : (
            <Pressable
              onPress={() => handleAddLocation(item)}
              disabled={isSaved}
              accessibilityRole="button"
              accessibilityLabel={
                isSaved
                  ? t('weather.alreadySavedA11y', { name: item.name })
                  : t('weather.saveNamedA11y', { name: item.name })
              }
              android_ripple={{ color: colors.grey5, borderless: true, radius: 24 }}
              className="h-12 w-12 items-center justify-center"
              testID={testIds.weather.addLocationBtn}
            >
              <Icon
                name={isSaved ? 'check-circle' : 'plus-circle-outline'}
                size={24}
                color={isSaved ? colors.primary : colors.foreground}
              />
            </Pressable>
          )
        }
      />
    );
  };

  const isQuerying = query.trim().length >= 2;
  const showStartRows = !isQuerying && results.length === 0;

  const renderEmpty = () => {
    if (isLoading || isGettingLocation) return null;
    if (error) {
      return <EmptyState icon="alert-circle-outline" tone="error" title={error} />;
    }
    if (isQuerying) {
      return (
        <EmptyState
          icon="map-search-outline"
          title={t('weather.noLocationsFound', { query: query.trim() })}
          body={t('weather.tryDifferentSearch')}
        />
      );
    }
    return null;
  };

  return (
    <View className="flex-1 bg-background">
      <PlaceSearchHeader
        query={query}
        onChangeQuery={handleQueryChange}
        onClose={() => router.back()}
        isSearching={isLoading}
        testIDs={{
          searchInput: testIds.weather.searchInput,
          searchClose: testIds.weather.searchClose,
          searchClear: testIds.weather.searchClear,
        }}
      />
      <FlatList
        data={results}
        renderItem={renderResultItem}
        keyExtractor={(item) => item.id.toString()}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 16 }}
        ListHeaderComponent={
          showStartRows ? (
            <>
              <ListRow
                icon="crosshairs-gps"
                tone="primary"
                title={
                  isGettingLocation
                    ? t('seasons.findingYourLocation')
                    : t('seasons.yourCurrentLocation')
                }
                trailing={
                  isGettingLocation ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : null
                }
                onPress={handleUseDeviceLocation}
                disabled={isGettingLocation}
                testID={testIds.weather.searchCurrentLocation}
              />
              {recentSearches.length > 0 ? (
                <>
                  <SectionHeader title={t('weather.recentSearches')} />
                  {recentSearches.map((term) => (
                    <ListRow
                      key={term}
                      icon="history"
                      title={term}
                      onPress={() => handleRecentSearchPress(term)}
                      testID={testIds.weather.recentSearch(term)}
                    />
                  ))}
                </>
              ) : null}
            </>
          ) : undefined
        }
        ListEmptyComponent={renderEmpty() ?? undefined}
      />
      <Snackbar ref={snackbar} testID={testIds.weather.snackbar} />
    </View>
  );
}

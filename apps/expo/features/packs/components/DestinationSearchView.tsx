import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { EmptyState, ListRow, SectionHeader } from 'expo-app/components/md3';
import { usePlaceSearch } from 'expo-app/features/packs/hooks/usePlaceSearch';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Selectors for the view's controls, so each screen that hosts it keeps its own. */
export interface DestinationSearchTestIds {
  searchInput: string;
  searchClose: string;
  searchClear: string;
  currentLocation: string;
  place: (id: string) => string;
  savedPlace?: (id: string) => string;
}

/** A place the user already keeps, offered for a one-tap pick before they type. */
export interface SavedPlace {
  id: string;
  name: string;
  supporting?: string | null;
}

interface DestinationSearchViewProps {
  visible: boolean;
  isLocating: boolean;
  onClose: () => void;
  onPlaceSelected: (address: string) => void;
  onCurrentLocationPress: () => void;
  /** Listed under their own header while the query is empty; hidden when there are none. */
  savedPlaces?: {
    title: string;
    places: readonly SavedPlace[];
    onSelect: (place: SavedPlace) => void;
  };
  testIDs?: DestinationSearchTestIds;
}

/**
 * MD3 full-screen search view, the pattern Google Maps and Google Weather use for picking a place:
 * {@link PlaceSearchHeader} over a list whose first row is the
 * device's location, followed by place matches as the user types.
 */
export function DestinationSearchView({
  visible,
  isLocating,
  onClose,
  onPlaceSelected,
  onCurrentLocationPress,
  savedPlaces,
  testIDs = testIds.seasonSuggestions,
}: DestinationSearchViewProps) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const { results, isSearching, isActive } = usePlaceSearch(query);

  const close = () => {
    setQuery('');
    onClose();
  };

  const select = (address: string) => {
    setQuery('');
    onPlaceSelected(address);
  };

  const showEmpty = isActive && !isSearching && results.length === 0;
  const visibleSavedPlaces = !isActive && savedPlaces?.places.length ? savedPlaces : null;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={close}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <PlaceSearchHeader
          query={query}
          onChangeQuery={setQuery}
          onClose={close}
          isSearching={isSearching}
          testIDs={testIDs}
        />

        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          ListHeaderComponent={
            <>
              <ListRow
                icon="crosshairs-gps"
                tone="primary"
                title={
                  isLocating ? t('seasons.findingYourLocation') : t('seasons.yourCurrentLocation')
                }
                trailing={
                  isLocating ? <ActivityIndicator size="small" color={colors.primary} /> : null
                }
                onPress={onCurrentLocationPress}
                disabled={isLocating}
                testID={testIDs.currentLocation}
              />
              {visibleSavedPlaces ? (
                <>
                  <SectionHeader title={visibleSavedPlaces.title} />
                  {visibleSavedPlaces.places.map((place) => (
                    <ListRow
                      key={place.id}
                      icon="map-marker-outline"
                      title={place.name}
                      supporting={place.supporting}
                      onPress={() => {
                        setQuery('');
                        visibleSavedPlaces.onSelect(place);
                      }}
                      testID={testIDs.savedPlace?.(place.id)}
                    />
                  ))}
                </>
              ) : null}
            </>
          }
          renderItem={({ item }) => (
            <ListRow
              icon="map-marker-outline"
              title={item.name}
              supporting={item.region || null}
              onPress={() => select(item.address)}
              testID={testIDs.place(item.id)}
            />
          )}
          ListEmptyComponent={
            showEmpty ? (
              <EmptyState icon="map-search-outline" title={t('seasons.noPlacesFound')} />
            ) : undefined
          }
        />
      </View>
    </Modal>
  );
}

/**
 * The MD3 search view header: a 72dp bar under the status bar with a back arrow, the input, and a
 * spinner while searching or a clear button once there is text, over a hairline divider.
 */
export function PlaceSearchHeader({
  query,
  onChangeQuery,
  onClose,
  isSearching,
  placeholder,
  testIDs,
}: {
  query: string;
  onChangeQuery: (query: string) => void;
  onClose: () => void;
  isSearching: boolean;
  placeholder?: string;
  testIDs: Pick<DestinationSearchTestIds, 'searchInput' | 'searchClose' | 'searchClear'>;
}) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top, backgroundColor: colors.popover }}>
      <View style={styles.header}>
        <Pressable
          onPress={onClose}
          hitSlop={4}
          style={styles.iconButton}
          accessibilityRole="button"
          accessibilityLabel={t('seasons.closeSearch')}
          testID={testIDs.searchClose}
          android_ripple={{ color: colors.grey5, borderless: true, radius: 20 }}
        >
          <Icon name="arrow-left" size={24} color={colors.foreground} />
        </Pressable>
        <TextInput
          autoFocus
          value={query}
          onChangeText={onChangeQuery}
          placeholder={placeholder ?? t('seasons.searchPlacePlaceholder')}
          placeholderTextColor={colors.grey2}
          returnKeyType="search"
          autoCorrect={false}
          style={[styles.input, { color: colors.foreground }]}
          testID={testIDs.searchInput}
        />
        {isSearching ? (
          <View style={styles.iconButton}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : query.length > 0 ? (
          <Pressable
            onPress={() => onChangeQuery('')}
            hitSlop={4}
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel={t('seasons.clearSearch')}
            testID={testIDs.searchClear}
            android_ripple={{ color: colors.grey5, borderless: true, radius: 20 }}
          >
            <Icon name="close" size={24} color={colors.grey2} />
          </Pressable>
        ) : null}
      </View>
      <View style={[styles.divider, { backgroundColor: colors.grey4 }]} />
    </View>
  );
}

/** The collapsed MD3 search bar that opens the search view. */
export function DestinationSearchBar({ onPress }: { onPress: () => void }) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  return (
    <View style={styles.barClip}>
      <Pressable
        onPress={onPress}
        accessibilityRole="search"
        testID={testIds.seasonSuggestions.searchBar}
        android_ripple={{ color: colors.grey4 }}
        style={[styles.bar, { backgroundColor: colors.grey5 }]}
      >
        <Icon name="magnify" size={24} color={colors.grey2} />
        <Text variant="body" className="flex-1 text-muted-foreground" numberOfLines={1}>
          {t('seasons.destinationPrompt')}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    gap: 4,
  },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 0 },
  divider: { height: StyleSheet.hairlineWidth },
  barClip: { borderRadius: 28, overflow: 'hidden' },
  bar: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
  },
});

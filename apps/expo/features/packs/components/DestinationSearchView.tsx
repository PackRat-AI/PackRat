import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { EmptyState, ListRow } from 'expo-app/components/md3';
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

interface DestinationSearchViewProps {
  visible: boolean;
  isLocating: boolean;
  onClose: () => void;
  onPlaceSelected: (address: string) => void;
  onCurrentLocationPress: () => void;
}

/**
 * MD3 full-screen search view, the pattern Google Maps and Google Weather use for picking a place:
 * a 72dp header with back arrow, input and clear button over a list whose first row is the
 * device's location, followed by place matches as the user types.
 */
export function DestinationSearchView({
  visible,
  isLocating,
  onClose,
  onPlaceSelected,
  onCurrentLocationPress,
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

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={close}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <View style={{ paddingTop: insets.top, backgroundColor: colors.popover }}>
          <View style={styles.header}>
            <Pressable
              onPress={close}
              hitSlop={4}
              style={styles.iconButton}
              accessibilityRole="button"
              accessibilityLabel={t('seasons.closeSearch')}
              testID={testIds.seasonSuggestions.searchClose}
              android_ripple={{ color: colors.grey5, borderless: true, radius: 20 }}
            >
              <Icon name="arrow-left" size={24} color={colors.foreground} />
            </Pressable>
            <TextInput
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder={t('seasons.searchPlacePlaceholder')}
              placeholderTextColor={colors.grey2}
              returnKeyType="search"
              autoCorrect={false}
              style={[styles.input, { color: colors.foreground }]}
              testID={testIds.seasonSuggestions.searchInput}
            />
            {isSearching ? (
              <View style={styles.iconButton}>
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
            ) : query.length > 0 ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={4}
                style={styles.iconButton}
                accessibilityRole="button"
                accessibilityLabel={t('seasons.clearSearch')}
                testID={testIds.seasonSuggestions.searchClear}
                android_ripple={{ color: colors.grey5, borderless: true, radius: 20 }}
              >
                <Icon name="close" size={24} color={colors.grey2} />
              </Pressable>
            ) : null}
          </View>
          <View style={[styles.divider, { backgroundColor: colors.grey4 }]} />
        </View>

        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          ListHeaderComponent={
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
              testID={testIds.seasonSuggestions.currentLocation}
            />
          }
          renderItem={({ item }) => (
            <ListRow
              icon="map-marker-outline"
              title={item.name}
              supporting={item.region || null}
              onPress={() => select(item.address)}
              testID={testIds.seasonSuggestions.place(item.id)}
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

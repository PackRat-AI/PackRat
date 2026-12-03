import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { normalize } from '@packrat/units';
import { Icon } from 'expo-app/components/Icon';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { SearchField } from 'expo-app/features/trip-stats/components/StatsParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useCatalogItemsInfinite } from '../hooks/useCatalogItems';
import type { CatalogItem } from '../types';
import { CatalogItemImage } from './CatalogItemImage';

const DEBOUNCE_MS = 350;

/**
 * Catalog search that ends in a choice: a result, or a row to carry on by hand with whatever was
 * typed. Used to start adding gear or a shopping-list item from the catalog.
 */
export function CatalogSearchPicker({
  placeholder,
  hint,
  noResults,
  errorMessage,
  manualLabel,
  onPick,
  onManual,
  badgeFor,
  searchTestID,
  resultTestID,
  manualTestID,
}: {
  placeholder: string;
  hint: string;
  noResults: string;
  errorMessage: string;
  /** Label of the "carry on by hand" row for the current query. */
  manualLabel: (query: string) => string;
  onPick: (item: CatalogItem) => void;
  onManual: (query: string) => void;
  /** A short note on a result the user already has, e.g. "In your gear". */
  badgeFor?: (item: CatalogItem) => string | null;
  searchTestID: string;
  resultTestID: (id: number) => string;
  manualTestID: string;
}) {
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const search = useCatalogItemsInfinite({ query: debounced || undefined, limit: 20 });
  const results = useMemo(
    () => (debounced ? (search.data?.pages.flatMap((page) => page.items) ?? []) : []),
    [debounced, search.data],
  );

  const manualRow = (
    <Pressable
      onPress={() => onManual(query.trim())}
      accessibilityRole="button"
      android_ripple={{ color: colors.grey5 }}
      className="min-h-14 flex-row items-center gap-4 px-4"
      testID={manualTestID}
    >
      <Icon name="pencil-plus-outline" size={24} color={colors.primary} />
      <Text variant="body" style={{ color: colors.primary }} className="flex-1" numberOfLines={2}>
        {manualLabel(query.trim())}
      </Text>
    </Pressable>
  );

  return (
    <View className="flex-1">
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder={placeholder}
        testID={searchTestID}
      />
      <FlatList
        data={results}
        keyExtractor={(item) => String(item.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={() => {
          if (search.hasNextPage && !search.isFetchingNextPage) void search.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          !debounced ? (
            <Text variant="body" className="px-4 py-4 text-muted-foreground">
              {hint}
            </Text>
          ) : search.isError ? (
            <Text variant="body" className="px-4 py-4 text-muted-foreground">
              {errorMessage}
            </Text>
          ) : !search.isLoading && results.length === 0 ? (
            <Text variant="body" className="px-4 py-4 text-muted-foreground">
              {noResults}
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => {
          const badge = badgeFor?.(item) ?? null;
          const weight =
            item.weight != null
              ? formatGrams(normalize({ weight: item.weight, unit: item.weightUnit ?? 'g' }))
              : null;
          return (
            <Pressable
              onPress={() => onPick(item)}
              accessibilityRole="button"
              android_ripple={{ color: colors.grey5 }}
              className="min-h-[72px] flex-row items-center gap-4 px-4 py-2"
              testID={resultTestID(item.id)}
            >
              <CatalogItemImage imageUrl={item.images?.[0]} className="h-14 w-14 rounded-lg" />
              <View className="flex-1 gap-0.5">
                <Text variant="body" numberOfLines={2}>
                  {item.name}
                </Text>
                <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
                  {[item.brand, weight].filter(Boolean).join(' · ')}
                </Text>
                {badge ? (
                  <Text variant="footnote" className="font-medium text-primary">
                    {badge}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        }}
        ListFooterComponent={
          <>
            {search.isLoading || search.isFetchingNextPage ? (
              <View className="py-4">
                <ActivityIndicator />
              </View>
            ) : null}
            {manualRow}
            <View className="h-8" />
          </>
        }
      />
    </View>
  );
}

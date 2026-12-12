import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { normalize } from '@packrat/units';
import { FilterChipRow } from 'expo-app/components/FilterChipRow';
import { Icon } from 'expo-app/components/Icon';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { SearchField } from 'expo-app/features/trip-stats/components/StatsParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { decodeHtmlEntities } from 'expo-app/lib/utils/decodeHtmlEntities';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useCatalogItemsInfinite } from '../hooks/useCatalogItems';
import { useCatalogItemsCategories } from '../hooks/useCatalogItemsCategories';
import type { CatalogItem } from '../types';
import { CatalogItemImage } from './CatalogItemImage';

const DEBOUNCE_MS = 300;
const PAGE_SIZE = 30;

/**
 * Catalog browse and search that ends in a choice: a result, or the row on top to carry on by
 * hand with whatever was typed. Category chips narrow the list. Used to start adding gear or a
 * shopping-list item from the catalog.
 */
export function CatalogSearchPicker({
  placeholder,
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
  const appBarScroll = useTopAppBarScroll();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const trimmed = query.trim();

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(trimmed), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmed]);

  const { data: categoryData } = useCatalogItemsCategories();
  // The hook leads with its own "All"; here no chip selected means all.
  const categories = useMemo(() => (categoryData ?? []).slice(1), [categoryData]);

  const search = useCatalogItemsInfinite({
    query: debounced || undefined,
    category: category ?? undefined,
    limit: PAGE_SIZE,
  });
  // While typing runs ahead of the search, the old results would pass for new ones, so none show.
  const settled = trimmed === debounced;
  const results = useMemo(() => {
    if (!settled) return [];
    const seen = new Set<number>();
    return (search.data?.pages.flatMap((page) => page.items) ?? []).filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [settled, search.data]);
  const loading = !settled || search.isLoading;

  const manualRow = (
    <Pressable
      onPress={() => onManual(trimmed)}
      accessibilityRole="button"
      android_ripple={{ color: colors.grey5 }}
      className="min-h-14 flex-row items-center gap-4 px-4 py-2"
      testID={manualTestID}
    >
      <Icon name="pencil-plus-outline" size={24} color={colors.primary} />
      <Text variant="body" style={{ color: colors.primary }} className="flex-1" numberOfLines={2}>
        {manualLabel(trimmed)}
      </Text>
    </Pressable>
  );

  const emptyMessage =
    results.length > 0 || loading
      ? null
      : search.isError
        ? trimmed
          ? errorMessage
          : null
        : trimmed
          ? noResults
          : category
            ? t('catalog.picker.emptyCategory')
            : null;

  return (
    <View className="flex-1">
      <SearchField
        value={query}
        onChangeText={(next) => {
          // A new search spans the whole catalog, as store search does; a chip tapped after
          // typing still narrows the results.
          if (!query.trim() && next.trim()) setCategory(null);
          setQuery(next);
        }}
        placeholder={placeholder}
        testID={searchTestID}
      />
      <FilterChipRow
        options={categories.map((key) => ({
          key,
          label: decodeHtmlEntities(key),
          selected: key === category,
          testID: testIds.catalog.pickerCategory(key),
        }))}
        onToggle={(key) => setCategory((current) => (current === key ? null : key))}
      />
      <View className="flex-1">
        <FlatList
          {...appBarScroll}
          data={results}
          keyExtractor={(item) => String(item.id)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onEndReached={() => {
            if (settled && search.hasNextPage && !search.isFetchingNextPage) {
              void search.fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.5}
          ListHeaderComponent={
            <>
              {manualRow}
              {results.length > 0 ? (
                <Text
                  variant="subhead"
                  className="px-4 pb-1 pt-4 font-medium text-primary"
                  accessibilityRole="header"
                >
                  {category ? decodeHtmlEntities(category) : t('catalog.picker.all')}
                </Text>
              ) : null}
              {emptyMessage ? (
                <Text variant="body" className="px-4 py-4 text-muted-foreground">
                  {emptyMessage}
                </Text>
              ) : null}
            </>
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
              {search.isFetchingNextPage ? (
                <View className="py-4">
                  <ActivityIndicator />
                </View>
              ) : null}
              <View className="h-8" />
            </>
          }
        />
        {loading && results.length === 0 ? (
          <View
            pointerEvents="none"
            className="absolute inset-0 items-center justify-center"
            testID={testIds.catalog.pickerLoading}
          >
            <ActivityIndicator size="large" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

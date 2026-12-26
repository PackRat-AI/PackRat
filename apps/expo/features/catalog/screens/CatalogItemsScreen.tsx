import {
  getAppBarOptions,
  TopAppBarLargeTitle,
  TopAppBarPinned,
  useTopAppBarAnimatedScroll,
  useTopAppBarPinnedRow,
} from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { IosTransparentHeaderOverlapFix } from '@packrat/ui/src/ios-transparent-header-overlap-fix';
import { SearchOverlay } from '@packrat/ui/src/search-overlay';
import { Text } from '@packrat/ui/src/text';
import { catalogGroupVariantsAtom } from 'expo-app/atoms/catalogGroupAtom';
import { searchValueAtom } from 'expo-app/atoms/itemListAtoms';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { CategoriesFilter } from 'expo-app/components/CategoriesFilter';
import { FilterChipRow } from 'expo-app/components/FilterChipRow';
import { EmptyState } from 'expo-app/components/md3';
import { withAuthWall } from 'expo-app/features/auth/hocs';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { decodeHtmlEntities } from 'expo-app/lib/utils/decodeHtmlEntities';
import { Stack, useRouter } from 'expo-router';
import { useAtom, useSetAtom } from 'jotai';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, RefreshControl, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useDebounce } from 'use-debounce';
import { CatalogItemsAuthWall } from '../components';
import { CatalogItemCard } from '../components/CatalogItemCard';
import { useCatalogItemsInfinite } from '../hooks';
import { useCatalogItemsCategories } from '../hooks/useCatalogItemsCategories';
import { useVectorSearch } from '../hooks/useVectorSearch';
import { type CatalogItemGroup, groupCatalogItems } from '../lib/groupCatalogItems';
import type { CatalogItem } from '../types';

function CatalogItemsScreen() {
  const router = useRouter();
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarAnimatedScroll();
  const pinnedRow = useTopAppBarPinnedRow();
  const [searchValue, setSearchValue] = useAtom(searchValueAtom);
  const [activeFilter, setActiveFilter] = useState<'All' | string>('All');
  const [isManualRefresh, setIsManualRefresh] = useState(false);

  const [debouncedSearchValue] = useDebounce(searchValue, 400);

  const isSearching = searchValue.trim().length > 0;
  const trimmedQuery = debouncedSearchValue.trim();
  const isQueryReady = trimmedQuery.length > 0;

  const {
    data: categories,
    error: categoriesError,
    refetch: refetchCategories,
  } = useCatalogItemsCategories();

  const {
    data: paginatedData,
    isLoading: isPaginatedLoading,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    error: paginatedError,
  } = useCatalogItemsInfinite({
    category: activeFilter === 'All' ? undefined : activeFilter,
    limit: 80,
    sort: { field: 'createdAt', order: 'desc' },
  });

  const {
    data: vectorResult,
    isLoading: isVectorLoading,
    error: vectorError,
  } = useVectorSearch({ query: trimmedQuery, limit: 10 });
  const searchResults = vectorResult?.items ?? [];

  const paginatedItems = (paginatedData?.pages.flatMap((page) => page.items) ?? []).filter((item) =>
    Boolean(item?.id),
  );

  const groupedItems = useMemo(() => groupCatalogItems(paginatedItems), [paginatedItems]);

  const setGroupVariants = useSetAtom(catalogGroupVariantsAtom);

  const handleGroupPress = (group: CatalogItemGroup) => {
    setGroupVariants(group.variants);
    router.push({ pathname: '/catalog/[id]', params: { id: group.representative.id } });
  };

  const handleItemPress = (item: CatalogItem) => {
    router.push({ pathname: '/catalog/[id]', params: { id: item.id } });
  };
  const handleRefresh = async () => {
    setIsManualRefresh(true);
    await refetch();
    setIsManualRefresh(false);
  };

  const loadMore = () => {
    if (!isSearching && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  };

  const filters = categoriesError ? (
    <CategoriesFilter
      data={categories}
      onFilter={setActiveFilter}
      activeFilter={activeFilter}
      error={categoriesError}
      retry={refetchCategories}
      className="py-4"
    />
  ) : (
    <View className="pt-2 pb-2">
      <FilterChipRow
        options={(categories ?? []).map((category) => ({
          key: category,
          label: decodeHtmlEntities(category),
          selected: activeFilter === category,
          testID: `catalog:filter-${category}`,
        }))}
        onToggle={(key) => setActiveFilter(activeFilter === key ? 'All' : key)}
      />
    </View>
  );

  // On Android the filters are pinned over the list under the large title; iOS keeps them in the
  // (non-sticky) header.
  const listHeader =
    Platform.OS === 'android' ? (
      <TopAppBarLargeTitle title={t('catalog.title')} spaceBelow={pinnedRow.height} />
    ) : isSearching ? undefined : (
      <>
        <IosTransparentHeaderOverlapFix />
        {filters}
      </>
    );

  return (
    <>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('catalog.title'),
          headerBackVisible: false,
        }}
      />
      <SearchOverlay
        placeholder={t('catalog.searchPlaceholder')}
        value={searchValue}
        onChangeText={setSearchValue}
      >
        {!isSearching ? (
          <View className="flex-1 items-center justify-center p-4">
            <Text className="text-muted-foreground">{t('catalog.searchCatalog')}</Text>
          </View>
        ) : isVectorLoading || !isQueryReady ? (
          <View className="flex-1 items-center justify-center p-6">
            <ActivityIndicator className="text-primary" size="large" />
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
            <View className="px-4 pt-2 pb-3">
              {searchResults.length > 0 && (
                <Text variant="footnote" className="text-muted-foreground">
                  {searchResults.length} {t('catalog.results')}
                </Text>
              )}
            </View>

            {searchResults.map((item: CatalogItem) => (
              <View className="px-4" key={item.id}>
                <CatalogItemCard item={item} onPress={() => handleItemPress(item)} />
              </View>
            ))}

            {searchResults.length === 0 &&
              (vectorError ? (
                <EmptyState
                  tone="error"
                  icon="cloud-off-outline"
                  title={t('catalog.searchError')}
                  body={t('catalog.unableToSearch')}
                />
              ) : (
                <EmptyState
                  icon="magnify"
                  title={t('catalog.noResults')}
                  body={t('catalog.tryAdjustingFilters')}
                />
              ))}
          </ScrollView>
        )}
      </SearchOverlay>

      <View className="flex-1">
        <Animated.FlatList
          data={groupedItems}
          keyExtractor={(group) => group.key}
          renderItem={({ item: group }) => (
            <View className="px-4">
              <CatalogItemCard
                item={group.representative}
                onPress={() => handleGroupPress(group)}
              />
            </View>
          )}
          ListHeaderComponent={listHeader}
          {...appBarScroll}
          refreshControl={
            <RefreshControl
              refreshing={isManualRefresh}
              onRefresh={handleRefresh}
              progressViewOffset={pinnedRow.progressViewOffset}
            />
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 16 }}
          contentInsetAdjustmentBehavior="automatic"
          ListFooterComponent={
            <>
              <View className="py-4">
                {isFetchingNextPage ? <ActivityIndicator className="text-primary" /> : null}
              </View>
              <AndroidTabBarInsetFix />
            </>
          }
          ListEmptyComponent={
            isPaginatedLoading ? (
              <View className="flex-1 items-center justify-center p-8">
                <ActivityIndicator color={colors.primary} size="large" />
              </View>
            ) : paginatedError ? (
              <EmptyState
                tone="error"
                icon="cloud-off-outline"
                title={t('catalog.errorLoadingItems')}
                body={t('packs.loadFailedBody')}
                action={
                  <Button variant="tonal" onPress={() => refetch()} label={t('catalog.retry')} />
                }
              />
            ) : (
              <EmptyState
                icon="magnify"
                title={t('catalog.noItemsFound')}
                body={t('catalog.tryDifferentCategory')}
              />
            )
          }
        />
        <TopAppBarPinned onHeightChange={pinnedRow.onHeightChange}>
          {isSearching ? null : filters}
        </TopAppBarPinned>
      </View>
    </>
  );
}

export default withAuthWall({ Component: CatalogItemsScreen, AuthWall: CatalogItemsAuthWall });

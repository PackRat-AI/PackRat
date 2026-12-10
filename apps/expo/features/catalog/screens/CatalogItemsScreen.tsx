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
import { Icon } from 'expo-app/components/Icon';
import { withAuthWall } from 'expo-app/features/auth/hocs';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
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

  const filters = useMemo(
    () => (
      <CategoriesFilter
        data={categories}
        onFilter={setActiveFilter}
        activeFilter={activeFilter}
        error={categoriesError}
        retry={refetchCategories}
        className="py-4"
      />
    ),
    [categories, activeFilter, categoriesError, refetchCategories],
  );

  // On Android the filters are pinned over the list under the large title; iOS keeps them in the
  // (non-sticky) header.
  const listHeader = useMemo(() => {
    if (Platform.OS === 'android') {
      return <TopAppBarLargeTitle title={t('catalog.title')} spaceBelow={pinnedRow.height} />;
    }
    if (isSearching) return undefined;
    return (
      <>
        <IosTransparentHeaderOverlapFix />
        {filters}
      </>
    );
  }, [isSearching, filters, t, pinnedRow.height]);

  const emptyState = (
    <View className="flex-1 items-center justify-center p-8">
      {isPaginatedLoading ? (
        <ActivityIndicator color={colors.primary} size="large" />
      ) : paginatedError ? (
        <>
          <View className="bg-destructive/10 mb-4 rounded-full p-4">
            <Icon name="close" size={32} color="text-destructive" />
          </View>
          <Text className="mb-1 text-lg font-medium text-foreground">
            {t('catalog.errorLoadingItems')}
          </Text>
          <Text className="text-center text-muted-foreground">
            {paginatedError.message || t('catalog.somethingWentWrong')}
          </Text>

          <Button onPress={() => refetch()} className="mt-4" label={t('catalog.retry')} />
        </>
      ) : (
        <>
          <View className="mb-4 rounded-full bg-muted p-4">
            <Icon name="magnify" size={32} color="text-muted-foreground" />
          </View>
          <Text className="mb-1 text-lg font-medium text-foreground">
            {t('catalog.noItemsFound')}
          </Text>
          <Text className="text-center text-muted-foreground" wrap>
            {t('catalog.tryDifferentCategory')}
          </Text>
        </>
      )}
    </View>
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
            <View className="px-4 pt-2">
              {searchResults.length > 0 && (
                <Text className="text-xs text-muted-foreground">
                  {searchResults.length} {t('catalog.results')}
                </Text>
              )}
            </View>

            {searchResults.map((item: CatalogItem) => (
              <View className="px-4 pt-4" key={item.id}>
                <CatalogItemCard item={item} onPress={() => handleItemPress(item)} />
              </View>
            ))}

            {searchResults.length === 0 && (
              <View className="flex-1 items-center justify-center p-8">
                {vectorError ? (
                  <>
                    <View className="bg-destructive/10 mb-4 rounded-full p-4">
                      <Icon name="close-circle" size={32} color="text-destructive" />
                    </View>
                    <Text className="mb-1 text-lg font-medium text-foreground">
                      {t('catalog.searchError')}
                    </Text>
                    <Text className="text-center text-muted-foreground" wrap>
                      {t('catalog.unableToSearch')}
                    </Text>
                  </>
                ) : (
                  <>
                    <View className="mb-4 rounded-full bg-muted p-4">
                      <Icon name="magnify" size={32} color="text-muted-foreground" />
                    </View>
                    <Text className="mb-1 text-lg font-medium text-foreground">
                      {t('catalog.noResults')}
                    </Text>
                    <Text className="text-center text-muted-foreground" wrap>
                      {t('catalog.tryAdjustingFilters')}
                    </Text>
                  </>
                )}
              </View>
            )}
          </ScrollView>
        )}
      </SearchOverlay>

      <View className="flex-1">
        <Animated.FlatList
          data={groupedItems}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) => (
            <View className="px-4">
              <CatalogItemCard item={item.representative} onPress={() => handleGroupPress(item)} />
            </View>
          )}
          ItemSeparatorComponent={ItemSeparator}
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
                {isFetchingNextPage ? (
                  <ActivityIndicator className="text-primary" />
                ) : hasNextPage ? (
                  <Text className="text-center text-xs text-muted-foreground">
                    {t('catalog.scrollToLoadMore')}
                  </Text>
                ) : paginatedItems.length > 0 ? (
                  <Text className="text-center text-xs text-muted-foreground" wrap>
                    {t('catalog.endOfCatalog')}
                  </Text>
                ) : null}
              </View>
              <AndroidTabBarInsetFix />
            </>
          }
          ListEmptyComponent={emptyState}
        />
        <TopAppBarPinned onHeightChange={pinnedRow.onHeightChange}>
          {isSearching ? null : filters}
        </TopAppBarPinned>
      </View>
    </>
  );
}

function ItemSeparator() {
  return <View className="h-2" />;
}

export default withAuthWall({ Component: CatalogItemsScreen, AuthWall: CatalogItemsAuthWall });

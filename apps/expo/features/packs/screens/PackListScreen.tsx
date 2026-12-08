import { getAppBarOptions } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { IosTransparentHeaderOverlapFix } from '@packrat/ui/src/ios-transparent-header-overlap-fix';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { SearchOverlay } from '@packrat/ui/src/search-overlay';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { Icon } from 'expo-app/components/Icon';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { PackCard } from 'expo-app/features/packs/components/PackCard';
import { SearchResults } from 'expo-app/features/packs/components/SearchResults';
import SyncBanner from 'expo-app/features/packs/components/SyncBanner';
import { activeFilterAtom, searchValueAtom } from 'expo-app/features/packs/packListAtoms';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Link, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAtom } from 'jotai';
import { useCallback, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useDuplicatePackAction } from '../hooks/useDuplicatePackAction';
import { type ExplorePack, useExplorePacks } from '../hooks/useExplorePacks';
import { usePacks } from '../hooks/usePacks';
import type { Pack, PackCategory, PackInStore } from '../types';

type FilterOption = {
  label: string;
  value: PackCategory | 'all';
};

type PackListRow = {
  id: string;
  name: string;
  category: PackCategory | null;
};

function CreatePackIconButton() {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  return (
    <Link href="/pack/new" asChild>
      <Pressable
        testID={testIds.packs.createBtn}
        accessibilityLabel={t('packs.createNewPack')}
        className="mx-2"
      >
        <Icon name="plus" color={colors.foreground} />
      </Pressable>
    </Link>
  );
}

const USER_PACKS_INDEX = 0;
const EXPLORE_INDEX = 1;

export function PackListScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const userPacks = usePacks();
  const [searchValue, setSearchValue] = useAtom(searchValueAtom);
  const [activeFilter, setActiveFilter] = useAtom(activeFilterAtom);
  const { isAuthenticated } = useAuth();
  const { view } = useLocalSearchParams();
  // `all` is the segment's old name, kept so existing links still land on it.
  const isExploreView = view === 'explore' || view === 'all';
  const [selectedTypeIndex, setSelectedTypeIndex] = useState(
    isExploreView ? EXPLORE_INDEX : USER_PACKS_INDEX,
  );
  const isExploreSelected = selectedTypeIndex === EXPLORE_INDEX;
  const explorePacksQuery = useExplorePacks({
    enabled: isExploreSelected,
    search: searchValue,
    category: activeFilter,
  });
  const [duplicatingPackId, setDuplicatingPackId] = useState<string | null>(null);

  const { colors } = useColorScheme();

  const filterOptions: FilterOption[] = [
    { label: t('packs.all'), value: 'all' },
    { label: t('packs.categories.hiking'), value: 'hiking' },
    { label: t('packs.categories.backpacking'), value: 'backpacking' },
    { label: t('packs.categories.camping'), value: 'camping' },
    { label: t('packs.categories.climbing'), value: 'climbing' },
    { label: t('packs.categories.winter'), value: 'winter' },
    { label: t('packs.categories.desert'), value: 'desert' },
    { label: t('packs.categories.custom'), value: 'custom' },
  ];

  // Explore is searched, filtered and paged on the server; My Packs is local, so it filters here.
  const explorePacks = explorePacksQuery.data?.pages.flat();
  const filteredPacks: (ExplorePack | PackInStore)[] | undefined = isExploreSelected
    ? explorePacks
    : userPacks.filter((pack: PackListRow) => {
        const matchesSearch = pack.name.toLowerCase().includes(searchValue.toLowerCase());
        const matchesCategory = activeFilter === 'all' || pack.category === activeFilter;
        return matchesSearch && matchesCategory;
      });

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = explorePacksQuery;
  const handleEndReached = useCallback(() => {
    if (!isExploreSelected || !hasNextPage || isFetchingNextPage) return;
    fetchNextPage();
  }, [isExploreSelected, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const handlePackPress = useCallback(
    (pack: Pack | PackInStore) => {
      router.push({
        pathname: '/pack/[id]',
        params: { id: pack.id },
      });
    },
    [router],
  );

  const handleCreatePack = () => {
    router.push({ pathname: '/pack/new' });
  };

  const handleRetryExplorePacks = () => {
    explorePacksQuery.refetch();
  };

  // The copy is the viewer's own pack now, so it lives in My Packs: switch there and open it.
  const openDuplicatedPack = useCallback(
    (newPackId: string) => {
      setSelectedTypeIndex(USER_PACKS_INDEX);
      router.push({ pathname: '/pack/[id]', params: { id: newPackId } });
    },
    [router],
  );
  const {
    canDuplicate,
    isDuplicating,
    isBusy: isDuplicateBusy,
    duplicate: duplicateExplorePack,
  } = useDuplicatePackAction({ onDuplicated: openDuplicatedPack });

  const handleDuplicatePack = useCallback(
    async (pack: Pack) => {
      // One copy at a time: a second request must not take over the first card's spinner.
      if (isDuplicateBusy()) return;
      setDuplicatingPackId(pack.id);
      try {
        await duplicateExplorePack(pack.id);
      } finally {
        setDuplicatingPackId(null);
      }
    },
    [duplicateExplorePack, isDuplicateBusy],
  );

  const renderFilterChip = ({ label, value }: FilterOption) => (
    <TouchableOpacity
      key={value}
      onPress={() => setActiveFilter(value)}
      className={`mr-2 h-8 justify-center rounded-lg border px-4 ${activeFilter === value ? 'border-transparent bg-secondary' : 'border-border'}`}
    >
      <Text
        className={`text-sm font-medium ${activeFilter === value ? 'text-secondary-foreground' : 'text-muted-foreground'}`}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );

  const handleSearchResultPress = useCallback(
    (pack: Pack | PackInStore) => {
      handlePackPress(pack);
    },
    [handlePackPress],
  );

  const renderExploreEmptyState = () => {
    if (explorePacksQuery.isLoading) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <ActivityIndicator />
        </View>
      );
    }

    if (explorePacksQuery.isError) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <View className="bg-destructive/10 mb-4 rounded-full p-4">
            <Icon name="exclamation" size={32} color="text-destructive" />
          </View>
          <Text className="mb-2 text-lg font-medium text-foreground">
            {t('packs.failedToLoadPacks')}
          </Text>
          <Text className="mb-6 text-center text-muted-foreground">
            {explorePacksQuery.error?.message || t('packs.pleaseTryAgain')}
          </Text>
          <View className="flex-row justify-center">
            <Button variant="secondary" onPress={handleRetryExplorePacks}>
              <Text>{t('packs.tryAgain')}</Text>
            </Button>
          </View>
        </View>
      );
    }

    const activeCategory = filterOptions.find((option) => option.value === activeFilter);
    return (
      <View
        className="flex-1 items-center justify-center p-8"
        testID={testIds.packs.exploreEmptyState}
      >
        <View className="mb-4 rounded-full border border-border bg-card p-4">
          <Icon
            name="compass-outline"
            materialIcon={{ type: 'MaterialCommunityIcons', name: 'compass-outline' }}
            size={32}
            color={colors.grey2}
          />
        </View>
        <Text className="mb-2 text-center text-lg font-medium text-foreground">
          {activeFilter === 'all' || !activeCategory
            ? t('packs.exploreEmptyTitle')
            : t('packs.exploreEmptyFilteredTitle', {
                category: activeCategory.label.toLowerCase(),
              })}
        </Text>
        <Text className="text-center text-muted-foreground">
          {activeFilter === 'all'
            ? t('packs.exploreEmptyBody')
            : t('packs.exploreEmptyFilteredBody')}
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('navigation.packs'),
          headerBackVisible: false,
          headerRight: () => <CreatePackIconButton />,
        }}
      />
      <SearchOverlay
        value={searchValue}
        onChangeText={setSearchValue}
        androidHeaderRightActions={<CreatePackIconButton />}
      >
        {searchValue ? (
          <SearchResults
            // biome-ignore lint/suspicious/noExplicitAny: Treaty type divergence
            results={(filteredPacks || []) as any}
            searchValue={searchValue}
            onResultPress={handleSearchResultPress}
          />
        ) : (
          <View className="flex-1 items-center justify-center p-4">
            <Text className="text-muted-foreground">{t('packs.searchPacks')}</Text>
          </View>
        )}
      </SearchOverlay>

      <IosTransparentHeaderOverlapFix>
        <FlatList
          data={filteredPacks}
          keyExtractor={(pack) => pack.id}
          stickyHeaderIndices={[0]}
          contentInsetAdjustmentBehavior="automatic"
          renderItem={({ item: pack, index }) => (
            <View className="px-4 pt-4">
              {index === 0 && selectedTypeIndex === USER_PACKS_INDEX && (
                <Text className="pb-2 text-muted-foreground">
                  {filteredPacks?.length || 0} {filteredPacks?.length === 1 ? 'pack' : 'packs'}
                </Text>
              )}
              <PackCard
                // biome-ignore lint/suspicious/noExplicitAny: Treaty type divergence
                pack={pack as any}
                onPress={handlePackPress}
                onDuplicate={
                  selectedTypeIndex === EXPLORE_INDEX && canDuplicate
                    ? handleDuplicatePack
                    : undefined
                }
                isDuplicating={isDuplicating && duplicatingPackId === pack.id}
              />
            </View>
          )}
          refreshControl={
            selectedTypeIndex === EXPLORE_INDEX ? (
              <RefreshControl
                refreshing={explorePacksQuery.isRefetching}
                onRefresh={() => {
                  explorePacksQuery.refetch();
                }}
                tintColor={colors.primary}
              />
            ) : undefined
          }
          ListHeaderComponent={
            <View className="bg-background">
              {!isAuthenticated && <SyncBanner title={t('packs.syncBanner')} />}
              {isAuthenticated && (
                <View className="px-4">
                  <SegmentedControl
                    testID={testIds.packs.segmentedControl}
                    enabled={isAuthenticated}
                    values={[t('packs.segmentMyPacks'), t('packs.segmentExplore')]}
                    selectedIndex={selectedTypeIndex}
                    onIndexChange={(index) => {
                      setSelectedTypeIndex(index);
                    }}
                  />
                </View>
              )}
              <View className="bg-background px-4 py-2">
                <ScrollView horizontal showsHorizontalScrollIndicator={false} className="py-1">
                  {filterOptions.map(renderFilterChip)}
                </ScrollView>
              </View>
            </View>
          }
          ListEmptyComponent={
            selectedTypeIndex === EXPLORE_INDEX ? (
              renderExploreEmptyState()
            ) : (
              <View className="flex-1 items-center justify-center p-8">
                <View className="mb-4 rounded-full bg-muted p-4">
                  <Icon name="backpack" size={32} color="text-muted-foreground" />
                </View>
                <Text className="mb-1 text-lg font-medium text-foreground">
                  {t('packs.noPacksFound')}
                </Text>
                <Text className="mb-6 text-center text-muted-foreground">
                  {activeFilter === 'all'
                    ? "You haven't created or found any public packs yet."
                    : `You don't have any ${activeFilter} packs.`}
                </Text>
                <Button
                  testID={testIds.packs.emptyCreateBtn}
                  accessibilityLabel={t('packs.createNewPack')}
                  onPress={handleCreatePack}
                  label={t('packs.createNewPack')}
                />
              </View>
            )
          }
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            <>
              {isExploreSelected && isFetchingNextPage && (
                <View className="items-center py-4">
                  <ActivityIndicator />
                </View>
              )}
              <AndroidTabBarInsetFix />
            </>
          }
          contentContainerStyle={{ flexGrow: 1 }}
        />
      </IosTransparentHeaderOverlapFix>
    </SafeAreaView>
  );
}

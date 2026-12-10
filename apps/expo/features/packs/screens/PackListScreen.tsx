import {
  getAppBarOptions,
  TopAppBarLargeTitle,
  TopAppBarPinned,
  useTopAppBarAnimatedScroll,
  useTopAppBarPinnedRow,
} from '@packrat/ui/src/app-bar';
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
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAllPacks } from '../hooks/useAllPacks';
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
const ALL_PACKS_INDEX = 1;

export function PackListScreen() {
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarAnimatedScroll();
  const pinnedRow = useTopAppBarPinnedRow();
  const router = useRouter();
  const userPacks = usePacks();
  const [searchValue, setSearchValue] = useAtom(searchValueAtom);
  const [activeFilter, setActiveFilter] = useAtom(activeFilterAtom);
  const { isAuthenticated } = useAuth();
  const { view } = useLocalSearchParams();
  const isAllPacksView = view === 'all';
  const [selectedTypeIndex, setSelectedTypeIndex] = useState(
    isAllPacksView ? ALL_PACKS_INDEX : USER_PACKS_INDEX,
  );
  const allPacksQuery = useAllPacks(selectedTypeIndex === ALL_PACKS_INDEX);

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

  const packs = selectedTypeIndex === USER_PACKS_INDEX ? userPacks : allPacksQuery.data;

  const filteredPacks = packs?.filter((pack: PackListRow) => {
    const matchesSearch = pack.name.toLowerCase().includes(searchValue.toLowerCase());
    const matchesCategory = activeFilter === 'all' || pack.category === activeFilter;
    return matchesSearch && matchesCategory;
  });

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

  const handleRetryAllPacks = () => {
    allPacksQuery.refetch();
  };

  const renderFilterChip = ({ label, value }: FilterOption) => (
    <TouchableOpacity
      key={value}
      onPress={() => setActiveFilter(value)}
      className={`h-8 justify-center rounded-lg border px-4 ${activeFilter === value ? 'border-transparent bg-secondary' : 'border-border'}`}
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

  const renderAllPacksEmptyState = () => {
    if (allPacksQuery.isLoading) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <ActivityIndicator />
        </View>
      );
    }

    if (allPacksQuery.isError) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <View className="bg-destructive/10 mb-4 rounded-full p-4">
            <Icon name="exclamation" size={32} color="text-destructive" />
          </View>
          <Text className="mb-2 text-lg font-medium text-foreground">
            {t('packs.failedToLoadPacks')}
          </Text>
          <Text className="mb-6 text-center text-muted-foreground">
            {allPacksQuery.error?.message || t('packs.pleaseTryAgain')}
          </Text>
          <View className="flex-row justify-center">
            <Button variant="secondary" onPress={handleRetryAllPacks}>
              <Text>{t('packs.tryAgain')}</Text>
            </Button>
          </View>
        </View>
      );
    }

    // No packs found (success state but empty data)
    return (
      <View className="flex-1 items-center justify-center p-8">
        <View className="mb-4 rounded-full bg-muted p-4">
          <Icon name="basket-outline" size={32} color="text-muted-foreground" />
        </View>
        <Text className="mb-2 text-lg font-medium text-foreground">
          No {activeFilter === 'all' ? '' : activeFilter} packs found
        </Text>
        <Text className="mb-6 text-center text-muted-foreground">
          {activeFilter === 'all'
            ? 'No public packs are available at the moment.'
            : `No public ${activeFilter} packs are available.`}
        </Text>
        <Button
          testID={testIds.packs.emptyCreateBtn}
          accessibilityLabel={testIds.packs.emptyCreateBtn}
          onPress={handleCreatePack}
          label={t('packs.createNewPack')}
        />
      </View>
    );
  };

  const filters = (
    // iOS paints the sticky header itself; on Android TopAppBarPinned owns the (animated) fill.
    <View className={Platform.OS === 'ios' ? 'bg-background' : undefined}>
      {!isAuthenticated && <SyncBanner title={t('packs.syncBanner')} />}
      {isAuthenticated && (
        <View className="px-4">
          <SegmentedControl
            enabled={isAuthenticated}
            values={['My Packs', 'All Packs']}
            selectedIndex={selectedTypeIndex}
            onIndexChange={(index) => {
              setSelectedTypeIndex(index);
            }}
          />
        </View>
      )}
      {/* Chips run edge to edge and scroll under the screen margin; only their content is inset. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="py-3"
        contentContainerClassName="gap-2 px-4"
      >
        {filterOptions.map(renderFilterChip)}
      </ScrollView>
    </View>
  );

  const emptyState =
    selectedTypeIndex === ALL_PACKS_INDEX ? (
      renderAllPacksEmptyState()
    ) : (
      <View className="flex-1 items-center justify-center p-8">
        <View className="mb-4 rounded-full bg-muted p-4">
          <Icon name="backpack" size={32} color="text-muted-foreground" />
        </View>
        <Text className="mb-1 text-lg font-medium text-foreground">{t('packs.noPacksFound')}</Text>
        <Text className="mb-6 text-center text-muted-foreground">
          {activeFilter === 'all'
            ? "You haven't created or found any public packs yet."
            : `You don't have any ${activeFilter} packs.`}
        </Text>
        <Button onPress={handleCreatePack} label={t('packs.createNewPack')} />
      </View>
    );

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
        <View className="flex-1">
          <Animated.FlatList
            data={filteredPacks}
            keyExtractor={(item) => item.id}
            // iOS: the filters are the list's sticky header. Android: they are pinned over the list.
            stickyHeaderIndices={Platform.OS === 'ios' ? [0] : undefined}
            {...appBarScroll}
            contentInsetAdjustmentBehavior="automatic"
            renderItem={({ item, index }) => (
              <View className="px-4 pt-4">
                {index === 0 && selectedTypeIndex === USER_PACKS_INDEX && (
                  <Text className="pb-2 text-muted-foreground">
                    {filteredPacks?.length || 0} {filteredPacks?.length === 1 ? 'pack' : 'packs'}
                  </Text>
                )}
                <PackCard
                  // biome-ignore lint/suspicious/noExplicitAny: Treaty type divergence
                  pack={item as any}
                  onPress={handlePackPress}
                  showDuplicateButton={selectedTypeIndex === ALL_PACKS_INDEX}
                />
              </View>
            )}
            // Always mounted and only enabled for All Packs: adding or removing a refresh control
            // rebuilds the native scroller on Android, which jumps to the top unreported.
            refreshControl={
              <RefreshControl
                enabled={selectedTypeIndex === ALL_PACKS_INDEX}
                refreshing={selectedTypeIndex === ALL_PACKS_INDEX && allPacksQuery.isRefetching}
                onRefresh={() => {
                  allPacksQuery.refetch();
                }}
                tintColor={colors.primary}
                progressViewOffset={pinnedRow.progressViewOffset}
              />
            }
            ListHeaderComponent={
              Platform.OS === 'android' ? (
                <TopAppBarLargeTitle title={t('navigation.packs')} spaceBelow={pinnedRow.height} />
              ) : (
                filters
              )
            }
            ListEmptyComponent={emptyState}
            ListFooterComponent={<AndroidTabBarInsetFix />}
            contentContainerStyle={{ flexGrow: 1 }}
          />
          <TopAppBarPinned onHeightChange={pinnedRow.onHeightChange}>{filters}</TopAppBarPinned>
        </View>
      </IosTransparentHeaderOverlapFix>
    </SafeAreaView>
  );
}

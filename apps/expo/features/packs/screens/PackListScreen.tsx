import { makeEnumGuard } from '@packrat/guards';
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
import { Text } from '@packrat/ui/src/text';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { FilterChipRow } from 'expo-app/components/FilterChipRow';
import { EmptyState } from 'expo-app/components/md3';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { PackCard } from 'expo-app/features/packs/components/PackCard';
import { SearchResults } from 'expo-app/features/packs/components/SearchResults';
import SyncBanner from 'expo-app/features/packs/components/SyncBanner';
import { activeFilterAtom, searchValueAtom } from 'expo-app/features/packs/packListAtoms';
import { ExtendedFab, FAB_CLEARANCE } from 'expo-app/features/trip-stats/components/StatsParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAtom } from 'jotai';
import { useCallback, useState } from 'react';
import { Platform, RefreshControl, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAllPacks } from '../hooks/useAllPacks';
import { usePacks } from '../hooks/usePacks';
import type { Pack, PackCategory, PackInStore } from '../types';

type PackListRow = {
  id: string;
  name: string;
  category: PackCategory | null;
};

const USER_PACKS_INDEX = 0;
const ALL_PACKS_INDEX = 1;

const CATEGORIES = Object.freeze([
  'hiking',
  'backpacking',
  'camping',
  'climbing',
  'winter',
  'desert',
  'custom',
] as const satisfies readonly PackCategory[]);
const isListedCategory = makeEnumGuard(CATEGORIES);

/**
 * Packs, laid out like Gmail and Google Keep: search in the top app bar, a Mine / Community
 * segmented button, category filter chips, a list of pack cards, and the extended FAB for the
 * one primary action, starting a new pack.
 */
export function PackListScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const userPacks = usePacks();
  const [searchValue, setSearchValue] = useAtom(searchValueAtom);
  const [activeFilter, setActiveFilter] = useAtom(activeFilterAtom);
  const { isAuthenticated } = useAuth();
  const { view } = useLocalSearchParams();
  const [selectedTypeIndex, setSelectedTypeIndex] = useState(
    view === 'all' ? ALL_PACKS_INDEX : USER_PACKS_INDEX,
  );
  const isCommunity = selectedTypeIndex === ALL_PACKS_INDEX;
  const allPacksQuery = useAllPacks(isCommunity);
  const { colors } = useColorScheme();
  const appBarScroll = useTopAppBarAnimatedScroll();
  const pinnedRow = useTopAppBarPinnedRow();

  const packs = isCommunity ? allPacksQuery.data : userPacks;
  const filteredPacks = packs?.filter((pack: PackListRow) => {
    const matchesSearch = pack.name.toLowerCase().includes(searchValue.toLowerCase());
    const matchesCategory = activeFilter === 'all' || pack.category === activeFilter;
    return matchesSearch && matchesCategory;
  });

  const handlePackPress = useCallback(
    (pack: Pack | PackInStore) => router.push({ pathname: '/pack/[id]', params: { id: pack.id } }),
    [router],
  );
  const handleCreatePack = () => router.push({ pathname: '/pack/new' });

  const filters = (
    // iOS keeps these in the list header; on Android TopAppBarPinned owns the (animated) fill, so
    // nothing here may paint a background.
    <View className="pb-2">
      {!isAuthenticated && <SyncBanner title={t('packs.syncBanner')} />}
      {isAuthenticated && (
        <View className="px-4 pt-2 pb-1">
          <SegmentedControl
            enabled={isAuthenticated}
            values={[t('packs.mine'), t('packs.community')]}
            selectedIndex={selectedTypeIndex}
            onIndexChange={setSelectedTypeIndex}
          />
        </View>
      )}
      <FilterChipRow
        options={CATEGORIES.map((category) => ({
          key: category,
          label: t(`packs.categories.${category}`),
          selected: activeFilter === category,
          testID: `packs:filter-${category}`,
        }))}
        onToggle={(key) => {
          if (activeFilter === key) setActiveFilter('all');
          else if (isListedCategory(key)) setActiveFilter(key);
        }}
      />
    </View>
  );

  const packCount =
    filteredPacks && filteredPacks.length > 0 ? (
      <Text variant="footnote" className="px-4 pb-2 text-muted-foreground">
        {t('packs.packCount', { count: filteredPacks.length })}
      </Text>
    ) : null;

  const emptyState = () => {
    if (isCommunity && allPacksQuery.isLoading) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <ActivityIndicator />
        </View>
      );
    }
    if (isCommunity && allPacksQuery.isError) {
      return (
        <EmptyState
          tone="error"
          icon="cloud-off-outline"
          title={t('packs.failedToLoadPacks')}
          body={t('packs.loadFailedBody')}
          action={
            <Button variant="tonal" onPress={() => allPacksQuery.refetch()}>
              <Text>{t('packs.tryAgain')}</Text>
            </Button>
          }
        />
      );
    }
    if (isCommunity) {
      return (
        <EmptyState
          icon="account-group-outline"
          title={t('packs.emptyCommunityTitle')}
          body={t('packs.emptyCommunityBody')}
        />
      );
    }
    return (
      <EmptyState
        icon="bag-personal-outline"
        title={t('packs.emptyMineTitle')}
        body={activeFilter === 'all' ? t('packs.emptyMineBody') : t('packs.emptyMineFilteredBody')}
        action={
          activeFilter === 'all' ? (
            <Button
              testID={testIds.packs.emptyCreateBtn}
              accessibilityLabel={testIds.packs.emptyCreateBtn}
              onPress={handleCreatePack}
              label={t('packs.newPack')}
            />
          ) : undefined
        }
      />
    );
  };

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('navigation.packs'),
          headerBackVisible: false,
        }}
      />
      <SearchOverlay value={searchValue} onChangeText={setSearchValue}>
        {searchValue ? (
          <SearchResults
            // biome-ignore lint/suspicious/noExplicitAny: Treaty type divergence
            results={(filteredPacks || []) as any}
            searchValue={searchValue}
            onResultPress={handlePackPress}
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
            keyExtractor={(pack) => pack.id}
            contentInsetAdjustmentBehavior="automatic"
            renderItem={({ item: pack }) => (
              <View className="px-4">
                <PackCard
                  // biome-ignore lint/suspicious/noExplicitAny: Treaty type divergence
                  pack={pack as any}
                  onPress={handlePackPress}
                  showDuplicateButton={isCommunity}
                />
              </View>
            )}
            {...appBarScroll}
            // Always mounted and only enabled for Community: adding or removing a refresh control
            // rebuilds the native scroller on Android, which jumps to the top unreported.
            refreshControl={
              <RefreshControl
                enabled={isCommunity}
                refreshing={isCommunity && allPacksQuery.isRefetching}
                onRefresh={() => {
                  allPacksQuery.refetch();
                }}
                tintColor={colors.primary}
                colors={[colors.primary]}
                progressViewOffset={pinnedRow.progressViewOffset}
              />
            }
            ListHeaderComponent={
              Platform.OS === 'android' ? (
                <>
                  <TopAppBarLargeTitle
                    title={t('navigation.packs')}
                    spaceBelow={pinnedRow.height}
                  />
                  {packCount}
                </>
              ) : (
                <>
                  {filters}
                  {packCount}
                </>
              )
            }
            ListEmptyComponent={emptyState()}
            ListFooterComponent={
              <>
                <View style={{ height: FAB_CLEARANCE }} />
                <AndroidTabBarInsetFix />
              </>
            }
            contentContainerStyle={{ flexGrow: 1 }}
          />
          <TopAppBarPinned onHeightChange={pinnedRow.onHeightChange}>{filters}</TopAppBarPinned>
        </View>
      </IosTransparentHeaderOverlapFix>
      <ExtendedFab
        icon="plus"
        label={t('packs.newPack')}
        onPress={handleCreatePack}
        testID={testIds.packs.createBtn}
      />
    </SafeAreaView>
  );
}

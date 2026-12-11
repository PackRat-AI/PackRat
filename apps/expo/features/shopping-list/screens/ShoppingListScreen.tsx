import type { ShoppingListItem } from '@packrat/schemas/shoppingList';
import {
  getAppBarOptions,
  TopAppBarLargeTitle,
  TopAppBarPinned,
  useTopAppBarAnimatedScroll,
  useTopAppBarPinnedRow,
} from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { shoppingSortAtom } from 'expo-app/atoms/listPreferencesAtoms';
import { Icon } from 'expo-app/components/Icon';
import { formatPrice } from 'expo-app/features/gear/lib/format';
import { MessageState } from 'expo-app/features/gear/screens/GearInventoryScreen';
import {
  ExtendedFab,
  FAB_CLEARANCE,
  SearchField,
} from 'expo-app/features/trip-stats/components/StatsParts';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { usePendingSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useRouter } from 'expo-router';
import { useAtom } from 'jotai';
import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, SectionList, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ShoppingRow } from '../components/ShoppingRow';
import { useShoppingList, useShoppingListMutations } from '../hooks/useShoppingList';
import {
  estimatedTotal,
  groupShoppingByCategory,
  matchesShoppingQuery,
  SHOPPING_SORTS,
  sortShoppingItems,
  splitShoppingList,
} from '../utils/shoppingList';

const PURCHASED = '__purchased__';
const IS_ANDROID = Platform.OS === 'android';
const AnimatedSectionList = Animated.createAnimatedComponent(
  SectionList<ShoppingListItem, Section>,
);

type Section = { key: string; title: string; data: ShoppingListItem[] };

export function ShoppingListScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const gearEnabled = useFeatureFlag('enableGearInventory');
  const { data, isLoading, isError, refetch, isRefetching } = useShoppingList();
  const mutations = useShoppingListMutations();
  const snackbarRef = useRef<SnackbarHandle>(null);
  usePendingSnackbar({ scope: 'shoppingList', ref: snackbarRef });
  const appBarScroll = useTopAppBarAnimatedScroll();
  const pinnedRow = useTopAppBarPinnedRow();

  const [query, setQuery] = useState('');
  const [sort, setSort] = useAtom(shoppingSortAtom);
  const [showPurchased, setShowPurchased] = useState(false);

  const { toBuy, purchased } = useMemo(() => splitShoppingList(data), [data]);
  const visibleToBuy = useMemo(
    () =>
      sortShoppingItems({
        items: toBuy.filter((item) => matchesShoppingQuery({ item, query })),
        sort,
      }),
    [toBuy, query, sort],
  );
  const visiblePurchased = useMemo(
    () => purchased.filter((item) => matchesShoppingQuery({ item, query })),
    [purchased, query],
  );
  const total = estimatedTotal(toBuy);

  const sections: Section[] = useMemo(() => {
    const toBuySections: Section[] =
      sort === 'category'
        ? groupShoppingByCategory(visibleToBuy).map((group) => ({
            key: group.key || '__none__',
            title: group.key || t('shoppingList.uncategorized'),
            data: group.data,
          }))
        : visibleToBuy.length > 0
          ? [{ key: '__all__', title: '', data: visibleToBuy }]
          : [];
    return visiblePurchased.length > 0
      ? [
          ...toBuySections,
          {
            key: PURCHASED,
            title: t('shoppingList.purchased', { count: visiblePurchased.length }),
            data: showPurchased ? visiblePurchased : [],
          },
        ]
      : toBuySections;
  }, [sort, visibleToBuy, visiblePurchased, showPurchased, t]);

  const failed = ({ action, error }: { action: string; error: unknown }) => {
    Sentry.captureException(error, { tags: { feature: 'shoppingList', action } });
    void snackbarRef.current?.show({ message: t('shoppingList.actionFailed') });
  };

  const toggle = async (item: ShoppingListItem) => {
    const purchasing = !item.purchasedAt;
    mutations
      .setPurchased({ id: item.id, purchased: purchasing })
      .catch((error) => failed({ action: 'setPurchased', error }));
    if (!purchasing) return;
    const result = await snackbarRef.current?.show({
      message: t(gearEnabled ? 'shoppingList.purchasedDone' : 'shoppingList.purchasedDoneNoGear', {
        name: item.name,
      }),
      actionLabel: t('shoppingList.undo'),
    });
    if (result === 'actionPerformed') {
      await mutations
        .setPurchased({ id: item.id, purchased: false })
        .catch((error) => failed({ action: 'undoPurchase', error }));
    }
  };

  const clearPurchased = async () => {
    const items = purchased;
    mutations
      .remove(items.map((item) => item.id))
      .catch((error) => failed({ action: 'clearPurchased', error }));
    const result = await snackbarRef.current?.show({
      message: t('shoppingList.clearedPurchased', { count: items.length }),
      actionLabel: t('shoppingList.undo'),
    });
    if (result === 'actionPerformed') {
      await mutations.restore(items).catch((error) => failed({ action: 'undoClear', error }));
    }
  };

  const openItem = (item: ShoppingListItem) =>
    router.push({ pathname: '/shopping-list/[id]', params: { id: item.id } });

  const sortMenu = (
    <DropdownMenu
      items={SHOPPING_SORTS.map((key) =>
        createDropdownItem({
          actionKey: key,
          title: t(`shoppingList.sortBy.${key}`),
          state: { checked: sort === key },
        }),
      )}
      onItemPress={(menuItem) => {
        const next = SHOPPING_SORTS.find((key) => key === menuItem.actionKey);
        if (next) setSort(next);
      }}
      testID={testIds.shoppingList.sortMenu}
    >
      <View className="p-3" accessibilityRole="button" accessibilityLabel={t('shoppingList.sort')}>
        <Icon name="sort" size={24} color={colors.foreground} />
      </View>
    </DropdownMenu>
  );

  const searchField = (
    <SearchField
      value={query}
      onChangeText={setQuery}
      placeholder={t('shoppingList.searchPlaceholder')}
      testID={testIds.shoppingList.search}
    />
  );

  const totalLine = (
    <Text variant="title3" className="px-4 pb-2 font-semibold" testID={testIds.shoppingList.total}>
      {total > 0
        ? t('shoppingList.toBuyWithTotal', {
            count: toBuy.length,
            total: formatPrice({ value: total }),
          })
        : t('shoppingList.toBuy', { count: toBuy.length })}
    </Text>
  );

  const empty = !isLoading && !isError && (data ?? []).filter((i) => !i.deleted).length === 0;
  const showList = !isLoading && !empty && !(isError && !data);

  return (
    <SafeAreaView
      className="flex-1 bg-background"
      edges={['bottom']}
      testID={testIds.shoppingList.screen}
    >
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('shoppingList.title'),
          headerRight: empty ? undefined : () => sortMenu,
        }}
      />
      {/* With no list to scroll, the large title stays put above the loading, empty or error
          state. */}
      {showList ? null : <TopAppBarLargeTitle title={t('shoppingList.title')} />}
      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : empty ? (
        <View className="flex-1 items-center justify-center gap-3 px-8">
          <Icon name="cart-outline" size={56} color={colors.primary} />
          <Text variant="title3" className="text-center font-semibold">
            {t('shoppingList.emptyTitle')}
          </Text>
          <Text variant="body" className="text-center text-muted-foreground">
            {t('shoppingList.emptyBody')}
          </Text>
          <Button
            variant="filled"
            icon="storefront-outline"
            className="mt-2"
            onPress={() => router.navigate('/catalog')}
            testID={testIds.shoppingList.emptyBrowseCatalog}
          >
            <Text>{t('shoppingList.browseCatalog')}</Text>
          </Button>
          <Button
            variant="text"
            onPress={() => router.push('/shopping-list/add')}
            testID={testIds.shoppingList.emptyAddItem}
          >
            <Text>{t('shoppingList.addItem')}</Text>
          </Button>
        </View>
      ) : isError && !data ? (
        <MessageState
          icon="cloud-off-outline"
          title={t('shoppingList.loadErrorTitle')}
          body={t('shoppingList.loadErrorBody')}
          action={{ label: t('common.retry'), onPress: () => void refetch() }}
        />
      ) : (
        <View className="flex-1">
          {/* iOS keeps the search field above the list. On Android it scrolls up under the large
              title, then pins under the top app bar. */}
          {IS_ANDROID ? null : searchField}
          <AnimatedSectionList
            sections={sections}
            keyExtractor={(item) => item.id}
            // Headers stuck to the list top would sit under the pinned search field on Android.
            stickySectionHeadersEnabled={!IS_ANDROID}
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
            progressViewOffset={pinnedRow.progressViewOffset}
            {...appBarScroll}
            contentContainerClassName="pb-28"
            ListHeaderComponent={
              <>
                <TopAppBarLargeTitle
                  title={t('shoppingList.title')}
                  spaceBelow={pinnedRow.height}
                />
                {totalLine}
              </>
            }
            renderSectionHeader={({ section }) =>
              section.key === PURCHASED ? (
                <View className="min-h-12 flex-row items-center bg-background pl-4 pr-2">
                  <Pressable
                    onPress={() => setShowPurchased((value) => !value)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showPurchased }}
                    accessibilityLabel={
                      showPurchased
                        ? t('shoppingList.hidePurchased')
                        : t('shoppingList.showPurchased')
                    }
                    android_ripple={{ color: colors.grey5 }}
                    className="min-h-12 flex-1 flex-row items-center gap-2"
                    testID={testIds.shoppingList.purchasedToggle}
                  >
                    <Text variant="subhead" className="font-medium text-primary">
                      {section.title}
                    </Text>
                    <Icon
                      name={showPurchased ? 'chevron-up' : 'chevron-down'}
                      size={22}
                      color={colors.grey}
                    />
                  </Pressable>
                  <Button
                    variant="text"
                    onPress={() => void clearPurchased()}
                    testID={testIds.shoppingList.clearPurchased}
                  >
                    <Text>{t('shoppingList.clearPurchased')}</Text>
                  </Button>
                </View>
              ) : section.title ? (
                <Text
                  variant="subhead"
                  className="bg-background px-4 py-2 font-medium text-primary"
                  accessibilityRole="header"
                >
                  {section.title}
                </Text>
              ) : null
            }
            renderItem={({ item }) => (
              <ShoppingRow
                item={item}
                onToggle={(row) => void toggle(row)}
                onPress={openItem}
                testID={testIds.shoppingList.row(item.id)}
                checkboxTestID={testIds.shoppingList.checkbox(item.id)}
              />
            )}
            ListEmptyComponent={
              <MessageState
                icon="magnify"
                title={t('shoppingList.noMatches')}
                body={t('shoppingList.noMatchesBody')}
              />
            }
          />
          <TopAppBarPinned onHeightChange={pinnedRow.onHeightChange}>{searchField}</TopAppBarPinned>
        </View>
      )}
      {!empty && !isLoading ? (
        <ExtendedFab
          icon="plus"
          label={t('shoppingList.add')}
          onPress={() => router.push('/shopping-list/add')}
          testID={testIds.shoppingList.addFab}
        />
      ) : null}
      <Snackbar
        ref={snackbarRef}
        testID={testIds.shoppingList.snackbar}
        bottomOffset={FAB_CLEARANCE}
      />
    </SafeAreaView>
  );
}

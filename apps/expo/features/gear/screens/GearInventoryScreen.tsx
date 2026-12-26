import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import type { GearItem } from '@packrat/schemas/gear';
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
import { gearGroupedAtom, gearSortAtom } from 'expo-app/atoms/listPreferencesAtoms';
import { ContextualAppBar } from 'expo-app/components/ContextualAppBar';
import { FilterChipRow } from 'expo-app/components/FilterChipRow';
import { Icon } from 'expo-app/components/Icon';
import {
  PackPickerSheet,
  type PickedPack,
} from 'expo-app/features/packs/components/PackPickerSheet';
import {
  ExtendedFab,
  FAB_CLEARANCE,
  SearchField,
} from 'expo-app/features/trip-stats/components/StatsParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { usePendingSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useRouter } from 'expo-router';
import { useAtom } from 'jotai';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, SectionList, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CategorySheet } from '../components/CategorySheet';
import { GearRow } from '../components/GearRow';
import { useAddGearToPack } from '../hooks/useAddGearToPack';
import { useGearItems, useGearMutations } from '../hooks/useGear';
import { useFormatGrams } from '../lib/format';
import {
  filterGear,
  GEAR_SORTS,
  gearCategories,
  gearTotals,
  groupGearByCategory,
  sortGear,
} from '../utils/gearInventory';

const RETIRED_CHIP = '__retired__';
const IS_ANDROID = Platform.OS === 'android';

type GearSection = ReturnType<typeof groupGearByCategory>[number];
const AnimatedSectionList = Animated.createAnimatedComponent(SectionList<GearItem, GearSection>);

export function GearInventoryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();
  const { data: gear, isLoading, isError, refetch, isRefetching } = useGearItems();
  const mutations = useGearMutations();
  const { addGearToPack, undoAdd } = useAddGearToPack();

  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [retired, setRetired] = useState(false);
  const [sort, setSort] = useAtom(gearSortAtom);
  const [grouped, setGrouped] = useAtom(gearGroupedAtom);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const snackbarRef = useRef<SnackbarHandle>(null);
  const packSheetRef = useRef<BottomSheetModal>(null);
  const categorySheetRef = useRef<BottomSheetModal>(null);
  usePendingSnackbar({ scope: 'gear', ref: snackbarRef });
  const appBarScroll = useTopAppBarAnimatedScroll();
  const pinnedRow = useTopAppBarPinnedRow();

  const all = gear ?? [];
  const visible = useMemo(
    () =>
      sortGear({ items: filterGear({ items: all, filter: { query, categories, retired } }), sort }),
    [all, query, categories, retired, sort],
  );
  const sections = useMemo(
    () =>
      grouped
        ? groupGearByCategory(visible)
        : [{ key: '__all__', data: visible, count: visible.length, grams: 0 }],
    [grouped, visible],
  );
  const totals = gearTotals(visible);
  const allCategories = useMemo(
    () => gearCategories(all.filter((item) => item.status !== 'retired')),
    [all],
  );
  const hasRetired = all.some((item) => item.status === 'retired');
  const filtersActive = query.trim() !== '' || categories.length > 0 || retired;

  const selecting = selected.size > 0;
  const selectedItems = all.filter((item) => selected.has(item.id));
  const clearSelection = useCallback(() => setSelected(new Set()), []);

  const toggleSelected = (item: GearItem) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });

  const openItem = (item: GearItem) =>
    selecting
      ? toggleSelected(item)
      : router.push({ pathname: '/gear-inventory/[id]', params: { id: item.id } });

  const toggleChip = (key: string) => {
    if (key === RETIRED_CHIP) {
      setRetired((value) => !value);
      return;
    }
    setCategories((current) =>
      current.includes(key) ? current.filter((c) => c !== key) : [...current, key],
    );
  };

  const toggleSection = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const nameOrCount = (items: readonly GearItem[]) => ({
    count: items.length,
    name: items[0]?.name ?? '',
  });

  /** Shows the snackbar and runs `undo` if its action is tapped. */
  const confirmWithUndo = async ({
    message,
    undo,
  }: {
    message: string;
    undo: () => Promise<unknown>;
  }) => {
    const result = await snackbarRef.current?.show({ message, actionLabel: t('gear.undo') });
    if (result !== 'actionPerformed') return;
    try {
      await undo();
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'gearInventory', action: 'undo' } });
      void snackbarRef.current?.show({ message: t('gear.actionFailed') });
    }
  };

  /** Starts a write without waiting on it; the cache already shows the change. */
  const run = (action: string, task: Promise<unknown>) => {
    task.catch((error) => {
      Sentry.captureException(error, { tags: { feature: 'gearInventory', action } });
      void snackbarRef.current?.show({ message: t('gear.actionFailed') });
    });
  };

  const deleteSelection = async () => {
    const items = selectedItems;
    clearSelection();
    run('delete', mutations.remove(items.map((item) => item.id)));
    await confirmWithUndo({
      message: t('gear.deleted', nameOrCount(items)),
      undo: () => mutations.restore(items),
    });
  };

  const setStatusOfSelection = async () => {
    const items = selectedItems;
    const status = retired ? 'active' : 'retired';
    const ids = items.map((item) => item.id);
    clearSelection();
    run('status', mutations.updateMany({ ids, body: { status } }));
    await confirmWithUndo({
      message: t(retired ? 'gear.restoredDone' : 'gear.retiredDone', nameOrCount(items)),
      undo: () =>
        mutations.updateMany({ ids, body: { status: status === 'active' ? 'retired' : 'active' } }),
    });
  };

  const moveSelection = async (category: string) => {
    categorySheetRef.current?.dismiss();
    const items = selectedItems;
    clearSelection();
    run(
      'category',
      mutations.updateMany({ ids: items.map((item) => item.id), body: { category } }),
    );
    await confirmWithUndo({
      message: t('gear.categoryChanged', { ...nameOrCount(items), category }),
      undo: () =>
        Promise.all(
          items.map((item) => mutations.update({ id: item.id, body: { category: item.category } })),
        ),
    });
  };

  const addSelectionToPack = async (pack: PickedPack) => {
    packSheetRef.current?.dismiss();
    const items = selectedItems;
    clearSelection();
    const ids = addGearToPack({ gear: items, packId: pack.id });
    if (ids.length === 0) {
      void snackbarRef.current?.show({ message: t('gear.alreadyInPack', { pack: pack.name }) });
      return;
    }
    await confirmWithUndo({
      message: t('gear.addedToPack', { count: ids.length, pack: pack.name }),
      undo: () => undoAdd(ids),
    });
  };

  const sortMenu = (
    <DropdownMenu
      items={[
        ...GEAR_SORTS.map((key) =>
          createDropdownItem({
            actionKey: `sort:${key}`,
            title: t(`gear.sortBy.${key}`),
            state: { checked: sort === key },
          }),
        ),
        createDropdownItem({
          actionKey: 'group',
          title: t('gear.groupByCategory'),
          state: { checked: grouped },
        }),
      ]}
      onItemPress={(item) => {
        if (item.actionKey === 'group') {
          setGrouped(!grouped);
          return;
        }
        const next = GEAR_SORTS.find((key) => item.actionKey === `sort:${key}`);
        if (next) setSort(next);
      }}
      testID={testIds.gear.sortMenu}
    >
      <View className="p-3" accessibilityRole="button" accessibilityLabel={t('gear.sort')}>
        <Icon name="sort" size={24} color={colors.foreground} />
      </View>
    </DropdownMenu>
  );

  const header = selecting
    ? {
        header: () => (
          <ContextualAppBar
            title={t('gear.selected', { count: selected.size })}
            onClose={clearSelection}
            closeLabel={t('gear.clearSelection')}
            closeTestID={testIds.gear.selectionClose}
            actions={[
              {
                key: 'pack',
                icon: 'bag-personal-outline',
                label: t('gear.addToPack'),
                onPress: () => packSheetRef.current?.present(),
                testID: testIds.gear.selectionAddToPack,
              },
              {
                key: 'category',
                icon: 'tag-outline',
                label: t('gear.changeCategory'),
                onPress: () => categorySheetRef.current?.present(),
                testID: testIds.gear.selectionCategory,
              },
              {
                key: 'retire',
                icon: retired ? 'archive-arrow-up-outline' : 'archive-outline',
                label: retired ? t('gear.restore') : t('gear.retire'),
                onPress: () => void setStatusOfSelection(),
                testID: testIds.gear.selectionRetire,
              },
              {
                key: 'delete',
                icon: 'delete-outline',
                label: t('gear.delete'),
                onPress: () => void deleteSelection(),
                testID: testIds.gear.selectionDelete,
              },
            ]}
          />
        ),
      }
    : { ...getAppBarOptions(), headerRight: () => sortMenu };

  const chipOptions = [
    ...(hasRetired || retired
      ? [
          {
            key: RETIRED_CHIP,
            label: t('gear.retired'),
            selected: retired,
            testID: testIds.gear.retiredChip,
          },
        ]
      : []),
    ...allCategories.map((category) => ({
      key: category,
      label: category,
      selected: categories.includes(category),
      testID: testIds.gear.categoryChip(category),
    })),
  ];

  const filters = (
    <>
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder={t('gear.searchPlaceholder')}
        testID={testIds.gear.search}
      />
      <FilterChipRow options={chipOptions} onToggle={toggleChip} />
    </>
  );

  const emptyInventory = !isLoading && !isError && all.length === 0;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['bottom']} testID={testIds.gear.screen}>
      <Stack.Screen options={{ title: t('gear.title'), ...header }} />
      {emptyInventory ? (
        <>
          <TopAppBarLargeTitle title={t('gear.title')} />
          <EmptyInventory
            onSearch={() => router.push('/gear-inventory/add')}
            onManual={() => router.push('/gear-inventory/form')}
          />
        </>
      ) : (
        <View className="flex-1">
          {/* iOS keeps the filters above the list. On Android they scroll up under the large
              title, then pin under the top app bar. */}
          {IS_ANDROID ? null : filters}
          <AnimatedSectionList
            sections={
              isLoading || (isError && all.length === 0)
                ? []
                : sections.map((section) => ({
                    ...section,
                    data: collapsed.has(section.key) ? [] : section.data,
                  }))
            }
            keyExtractor={(item) => item.id}
            // Headers stuck to the list top would sit under the pinned filters on Android.
            stickySectionHeadersEnabled={!IS_ANDROID}
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
            progressViewOffset={pinnedRow.progressViewOffset}
            {...appBarScroll}
            contentContainerClassName="pb-28"
            ListHeaderComponent={
              <>
                <TopAppBarLargeTitle title={t('gear.title')} spaceBelow={pinnedRow.height} />
                {!isLoading && visible.length > 0 ? (
                  <Text variant="subhead" className="px-4 pb-2 text-muted-foreground">
                    {t('gear.summary', { count: totals.count, weight: formatGrams(totals.grams) })}
                  </Text>
                ) : null}
              </>
            }
            renderSectionHeader={({ section }) =>
              grouped ? (
                <SectionHeader
                  title={section.key ? section.key : t('gear.uncategorized')}
                  meta={t('gear.sectionMeta', {
                    count: section.count,
                    weight: formatGrams(section.grams),
                  })}
                  collapsed={collapsed.has(section.key)}
                  onToggle={() => toggleSection(section.key)}
                  testID={testIds.gear.sectionHeader(section.key)}
                />
              ) : null
            }
            renderItem={({ item }) => (
              <GearRow
                item={item}
                selected={selected.has(item.id)}
                onPress={openItem}
                onLongPress={toggleSelected}
                testID={testIds.gear.row(item.id)}
              />
            )}
            ListEmptyComponent={
              isLoading ? (
                <View className="items-center py-16">
                  <ActivityIndicator />
                </View>
              ) : isError && all.length === 0 ? (
                <MessageState
                  icon="cloud-off-outline"
                  title={t('gear.loadErrorTitle')}
                  body={t('gear.loadErrorBody')}
                  action={{ label: t('common.retry'), onPress: () => void refetch() }}
                />
              ) : retired && categories.length === 0 && !query.trim() ? (
                <MessageState
                  icon="archive-outline"
                  title={t('gear.noRetiredTitle')}
                  body={t('gear.noRetiredBody')}
                />
              ) : (
                <MessageState
                  icon="magnify"
                  title={t('gear.noMatchesTitle')}
                  body={t('gear.noMatchesBody')}
                  action={
                    filtersActive
                      ? {
                          label: t('gear.clearFilters'),
                          onPress: () => {
                            setQuery('');
                            setCategories([]);
                            setRetired(false);
                          },
                          testID: testIds.gear.clearFilters,
                        }
                      : undefined
                  }
                />
              )
            }
          />
          <TopAppBarPinned onHeightChange={pinnedRow.onHeightChange}>{filters}</TopAppBarPinned>
        </View>
      )}
      {!selecting && !emptyInventory ? (
        <ExtendedFab
          icon="plus"
          label={t('gear.add')}
          onPress={() => router.push('/gear-inventory/add')}
          testID={testIds.gear.addFab}
        />
      ) : null}
      <PackPickerSheet ref={packSheetRef} onSelect={(pack) => void addSelectionToPack(pack)} />
      <CategorySheet
        ref={categorySheetRef}
        categories={allCategories}
        onChoose={(category) => void moveSelection(category)}
      />
      <Snackbar ref={snackbarRef} testID={testIds.gear.snackbar} bottomOffset={FAB_CLEARANCE} />
    </SafeAreaView>
  );
}

function SectionHeader({
  title,
  meta,
  collapsed,
  onToggle,
  testID,
}: {
  title: string;
  meta: string;
  collapsed: boolean;
  onToggle: () => void;
  testID: string;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onToggle}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ expanded: !collapsed }}
      accessibilityLabel={
        collapsed
          ? t('gear.expandSection', { name: title })
          : t('gear.collapseSection', { name: title })
      }
      android_ripple={{ color: colors.grey5 }}
      className="min-h-12 flex-row items-center gap-2 bg-background px-4 py-2"
    >
      <View className="flex-1">
        <Text variant="subhead" className="font-medium text-primary" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="footnote" className="text-muted-foreground">
          {meta}
        </Text>
      </View>
      <Icon name={collapsed ? 'chevron-down' : 'chevron-up'} size={24} color={colors.grey} />
    </Pressable>
  );
}

export function MessageState({
  icon,
  title,
  body,
  action,
}: {
  icon: string;
  title: string;
  body: string;
  action?: { label: string; onPress: () => void; testID?: string };
}) {
  const { colors } = useColorScheme();
  return (
    <View className="items-center gap-2 px-8 py-16">
      <Icon name={icon} size={48} color={colors.grey} />
      <Text variant="title3" className="text-center font-medium">
        {title}
      </Text>
      <Text variant="body" className="text-center text-muted-foreground">
        {body}
      </Text>
      {action ? (
        <Button variant="text" onPress={action.onPress} testID={action.testID} className="mt-2">
          <Text>{action.label}</Text>
        </Button>
      ) : null}
    </View>
  );
}

function EmptyInventory({ onSearch, onManual }: { onSearch: () => void; onManual: () => void }) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <View className="flex-1 items-center justify-center gap-3 px-8">
      <Icon name="bag-personal-outline" size={56} color={colors.primary} />
      <Text variant="title3" className="text-center font-semibold">
        {t('gear.emptyTitle')}
      </Text>
      <Text variant="body" className="text-center text-muted-foreground">
        {t('gear.emptyBody')}
      </Text>
      <Button
        variant="filled"
        icon="magnify"
        onPress={onSearch}
        className="mt-2"
        testID={testIds.gear.emptySearchCatalog}
      >
        <Text>{t('gear.searchCatalog')}</Text>
      </Button>
      <Button variant="text" onPress={onManual} testID={testIds.gear.emptyAddManually}>
        <Text>{t('gear.addManually')}</Text>
      </Button>
    </View>
  );
}

import { isDefined } from '@packrat/guards';
import { useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Text } from '@packrat/ui/src/text';
import * as Burnt from 'burnt';
import { appAlert } from 'expo-app/app/_layout';
import { devSkipAutoAnalyzeAtom } from 'expo-app/atoms/devAtoms';
import { Icon } from 'expo-app/components/Icon';
import {
  EmptyState,
  LinearProgress,
  type OverflowAction,
  OverflowMenu,
  SectionHeader,
  StatGrid,
  TonalChip,
  useCategoryPalette,
  WeightSplitBar,
} from 'expo-app/components/md3';
import { isAuthed } from 'expo-app/features/auth/store';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { ActivityPicker } from 'expo-app/features/packs/components/ActivityPicker';
import { GapAnalysisModal } from 'expo-app/features/packs/components/GapAnalysisModal';
import { PackItemCard } from 'expo-app/features/packs/components/PackItemCard';
import { ExtendedFab, FAB_CLEARANCE } from 'expo-app/features/trip-stats/components/StatsParts';
import { LocationPicker } from 'expo-app/features/weather/components';
import type { WeatherLocation } from 'expo-app/features/weather/types';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { obs } from 'expo-app/lib/store';
import { testIds } from 'expo-app/lib/testIds';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAtomValue } from 'jotai';
import { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AddPackItemActions from '../components/AddPackItemActions';
import { SharePackSheet } from '../components/SharePackSheet';
import {
  PackUnavailableError,
  usePackDetailsFromApi,
  usePackDetailsFromStore,
  usePackGapAnalysis,
} from '../hooks';
import { usePackOwnershipCheck } from '../hooks/usePackOwnershipCheck';
import { packsStore } from '../store';
import { packingModeStore } from '../store/packingMode';
import type { Pack, PackCategory, PackItem } from '../types';
import { packLinkUrl } from '../utils/packLinkUrl';
import { computeWeightAnalysis, formatShare } from '../utils/weightAnalysis';

export function PackDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams();
  const id = (Array.isArray(params.id) ? params.id[0] : params.id) as string;

  const isOwnedByUser = usePackOwnershipCheck(id);

  const DEFAULT_TAB = 'all';
  const [activeTab, setActiveTab] = useState(DEFAULT_TAB);
  // `?packing=1` opens straight into packing mode, e.g. from a trip's Start Packing button.
  const [isPackingMode, setIsPackingMode] = useState(() => params.packing === '1' && isOwnedByUser);
  const [packedItems, setPackedItems] = useState<Record<string, boolean>>(
    obs({ store: packingModeStore, id: id }).get() || {},
  );

  const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
  const [isActivityPickerOpen, setIsActivityPickerOpen] = useState(false);
  const [isGapAnalysisModalVisible, setIsGapAnalysisModalVisible] = useState(false);

  const [location, setLocation] = useState<WeatherLocation>();
  const [selectedActivity, setSelectedActivity] = useState<PackCategory>();

  const devSkipAutoAnalyze = useAtomValue(devSkipAutoAnalyzeAtom);

  const {
    mutate: analyzeGaps,
    data: gapAnalysis,
    isPending: isAnalyzing,
    isError: isAnalysisError,
    reset: resetAnalysis,
  } = usePackGapAnalysis();

  const packFromStore = usePackDetailsFromStore(id);
  const {
    pack: packFromApi,
    isLoading,
    isError,
    error,
    refetch,
  } = usePackDetailsFromApi({
    id,
    enabled: !isOwnedByUser,
  });

  // safe-cast: pack is guaranteed non-undefined by the early-return guard below;
  // TypeScript cannot track narrowing across the closure boundary.
  const pack = (isOwnedByUser ? packFromStore : packFromApi) as Pack;

  const { colors } = useColorScheme();
  const palette = useCategoryPalette();
  const formatGrams = useFormatGrams();
  const addItemActionsRef = useSheetRef();
  const shareSheetRef = useSheetRef();

  const handleItemPress = (item: PackItem) => {
    if (!item.id) return;
    router.push({
      pathname: `/item/[id]`,
      params: { id: item.id, packId: item.packId },
    });
  };

  const handleItemSelect = (item: PackItem) => {
    if (!item.id) return;
    setPackedItems((prev) => ({
      ...prev,
      [item.id]: !prev[item.id],
    }));
  };

  const handleResetPackingMode = () => {
    setPackedItems({});
  };

  const handleSavePackingMode = () => {
    obs({ store: packingModeStore, id: id }).set({ ...packedItems });
    setIsPackingMode(false);
    setActiveTab(DEFAULT_TAB); // Reset tab when toggling mode
    Burnt.toast({
      title: 'Packing state saved',
      preset: 'done',
    });
  };

  const handleExitPackingMode = () => {
    const exitPackingMode = () => {
      setIsPackingMode(!isPackingMode);
      setActiveTab(DEFAULT_TAB); // Reset tab when toggling mode
      setPackedItems(obs({ store: packingModeStore, id: id }).get() || {});
    };

    const packingState = obs({ store: packingModeStore, id: id }).get() || {};

    if (
      Object.entries(packedItems).every(([key, val]) =>
        packingState[key] ? packingState[key] === val : val === false,
      )
    )
      // Skip confirmation if nothing has changed
      return exitPackingMode();

    appAlert.current?.alert({
      title: t('packs.exitPackingMode'),
      message: t('packs.ifYouDont'),
      buttons: [
        {
          text: t('packs.exitWithoutSaving'),
          style: 'destructive',
          onPress: exitPackingMode,
        },
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.save'),
          style: 'default',
          onPress() {
            handleSavePackingMode();
          },
        },
      ],
    });
  };

  const handleTogglePackingMode = () => {
    if (isPackingMode) return handleExitPackingMode();
    setIsPackingMode(true);
  };

  const packingProgress = useMemo(() => {
    const totalItems = pack?.items?.length || 0;
    const packedCount = Object.values(packedItems).filter(Boolean).length;
    const percentage = totalItems > 0 ? Math.round((packedCount / totalItems) * 100) : 0;
    return { packed: packedCount, total: totalItems, percentage };
  }, [pack?.items?.length, packedItems]);

  const handleAnalyzeGapsPress = async () => {
    if (!isAuthed.peek()) {
      return router.push({
        pathname: '/auth',
        params: {
          redirectTo: `/pack/${pack.id}`,
          showSignInCopy: 'true',
        },
      });
    }

    // Start with activity selection
    setSelectedActivity(undefined);
    setLocation(undefined);
    setIsActivityPickerOpen(true);
  };

  const handleActivitySelect = (activity: PackCategory) => {
    setSelectedActivity(activity);
    setIsActivityPickerOpen(false);
    // After activity selection, show location picker
    setIsLocationPickerOpen(true);
  };

  const handleActivitySkip = () => {
    setSelectedActivity(undefined);
    setIsActivityPickerOpen(false);
    // If skipping activity, still show location picker (but location becomes required)
    setIsLocationPickerOpen(true);
  };

  const handleLocationSelect = (selectedLocation?: WeatherLocation) => {
    setLocation(selectedLocation);
    setIsLocationPickerOpen(false);

    if (!selectedActivity && !selectedLocation) return;

    resetAnalysis();
    setIsGapAnalysisModalVisible(true);
    if (!(__DEV__ && devSkipAutoAnalyze)) {
      analyzeGaps({
        packId: id,
        context: {
          destination: selectedLocation?.name,
          tripType: selectedActivity || pack.category,
          startDate: new Date().toISOString().split('T')[0],
        },
      });
    }
  };

  const handleRetryAnalysis = () => {
    resetAnalysis();
    analyzeGaps({
      packId: id,
      context: {
        destination: location?.name,
        tripType: selectedActivity || pack.category,
        startDate: new Date().toISOString().split('T')[0],
      },
    });
  };

  const getFilteredItems = () => {
    if (!pack?.items) return [];

    if (isPackingMode) {
      // In packing mode, filter by packing status
      switch (activeTab) {
        case 'unpacked':
          return pack.items.filter((item) => !packedItems[item.id]);
        case 'packed':
          return pack.items.filter((item) => packedItems[item.id]);
        default:
          return pack.items;
      }
    } else {
      // Regular mode, filter by item properties
      switch (activeTab) {
        case 'worn':
          return pack.items.filter((item) => item.worn);
        case 'consumable':
          return pack.items.filter((item) => item.consumable);
        default:
          return pack.items;
      }
    }
  };

  const filteredItems = getFilteredItems();

  const handleAskAI = () => {
    router.push({
      pathname: '/ai-chat',
      params: {
        packId: id,
        packName: pack.name,
        contextType: 'pack',
      },
    });
  };

  const handleAddItem = () => {
    addItemActionsRef.current?.present();
  };
  const shareLink = async () => {
    const url = packLinkUrl(pack.id);
    try {
      await Share.share({ message: url, url });
    } catch {
      // The share sheet was dismissed or unavailable; nothing to undo.
    }
  };

  // Someone else's pack is public, so its link goes straight out. Your own pack
  // opens the sheet that decides who can see it first.
  const handleSharePack = () => {
    if (isOwnedByUser) shareSheetRef.current?.present();
    else void shareLink();
  };

  const handleChangeAccess = (isPublic: boolean) => {
    if (pack.isPublic === isPublic) return;
    obs({ store: packsStore, id: pack.id }).assign({
      isPublic,
      localUpdatedAt: new Date().toISOString(),
    });
  };

  const overflowActions: OverflowAction[] = [
    ...(isOwnedByUser
      ? [
          {
            key: 'analyze',
            title: isAnalyzing ? t('packs.analyzing') : t('packs.findGaps'),
            onPress: () => {
              if (!isAnalyzing) void handleAnalyzeGapsPress();
            },
          },
        ]
      : []),
    ...((pack?.items?.length ?? 0) > 0
      ? [
          {
            key: 'breakdown',
            title: t('weightAnalysis.seeBreakdown'),
            onPress: () =>
              router.push({ pathname: '/weight-analysis/[id]', params: { id: pack.id } }),
          },
        ]
      : []),
  ];

  if (!isOwnedByUser && isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-1 items-center justify-center p-4">
          <ActivityIndicator />
        </View>
      </SafeAreaView>
    );
  }

  if (!isOwnedByUser && error instanceof PackUnavailableError) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <View
          className="flex-1 items-center justify-center gap-3 p-8"
          testID={testIds.packs.unavailableState}
        >
          <Icon name="bag-personal-off-outline" size={56} color={colors.grey} />
          <Text className="text-center text-xl font-medium">{t('packs.unavailableTitle')}</Text>
          <Text wrap className="text-center text-muted-foreground">
            {t('packs.unavailableBody')}
          </Text>
          <Button variant="tonal" className="mt-2" onPress={router.back}>
            <Text>Go Back</Text>
          </Button>
        </View>
      </SafeAreaView>
    );
  }

  if (!isOwnedByUser && isError) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-1 items-center justify-center p-8">
          <View className="bg-destructive/10 mb-4 rounded-full p-4">
            <Icon name="exclamation" size={32} color="text-destructive" />
          </View>
          <Text className="mb-2 text-lg font-medium text-foreground">
            Failed to load pack details
          </Text>
          <Text className="mb-6 text-center text-muted-foreground">
            {error?.message || 'Something went wrong. Please try again.'}
          </Text>
          <View className="flex-row justify-center gap-2">
            <Button variant="primary" onPress={() => refetch()}>
              <Text>Try Again</Text>
            </Button>
            <Button variant="secondary" onPress={router.back}>
              <Text>Go Back</Text>
            </Button>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!isDefined(pack)) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-1 items-center justify-center p-4">
          <ActivityIndicator />
        </View>
      </SafeAreaView>
    );
  }

  const analysis = computeWeightAnalysis({
    items: pack.items ?? [],
    includeWornAndConsumable: true,
  });
  const groups = computeWeightAnalysis({
    items: filteredItems,
    includeWornAndConsumable: true,
  }).categories;
  const itemCount = pack.items?.length ?? 0;
  const filterValues = isPackingMode
    ? (['all', 'unpacked', 'packed'] as const)
    : (['all', 'worn', 'consumable'] as const);
  const filterLabels = isPackingMode
    ? [t('packs.filterAll'), t('packs.filterUnpacked'), t('packs.filterPacked')]
    : [t('packs.filterAll'), t('packs.filterWorn'), t('packs.filterConsumable')];
  const selectedFilterIndex = Math.max(0, (filterValues as readonly string[]).indexOf(activeTab));

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <ScrollView contentContainerStyle={{ paddingBottom: FAB_CLEARANCE + 24 }}>
        {pack.image ? (
          <Image
            source={{ uri: pack.image }}
            style={{ width: '100%', aspectRatio: 16 / 9 }}
            resizeMode="cover"
          />
        ) : null}

        {/* Header: what this pack is */}
        <View className="gap-2 px-4 pt-4">
          <Text variant="title1" className="font-semibold">
            {pack.name}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            {pack.category ? (
              <TonalChip
                label={pack.category.charAt(0).toUpperCase() + pack.category.slice(1)}
                icon="tag-outline"
              />
            ) : null}
            <TonalChip
              label={pack.isPublic ? t('packs.public') : t('packs.private')}
              icon={pack.isPublic ? 'earth' : 'lock-outline'}
            />
            {(pack.tags ?? []).map((tag) => (
              <TonalChip key={tag} label={`#${tag}`} />
            ))}
          </View>
          {pack.description ? (
            <Text wrap variant="body" className="text-muted-foreground">
              {pack.description}
            </Text>
          ) : null}
        </View>

        {/* Actions: one row of buttons, like an app's page on Google Play */}
        <View className="flex-row items-center gap-2 px-4 pt-4">
          {isOwnedByUser ? (
            <Button
              variant="tonal"
              className="flex-1"
              onPress={handleTogglePackingMode}
              testID={testIds.packs.startPackingBtn}
            >
              <Icon name="bag-checked" size={18} />
              <Text>{isPackingMode ? t('packs.donePacking') : t('packs.startPacking')}</Text>
            </Button>
          ) : null}
          <Button
            variant="secondary"
            className={isOwnedByUser ? undefined : 'flex-1'}
            onPress={handleAskAI}
            testID={testIds.packs.askAIBtn}
          >
            <Icon name="creation-outline" size={18} />
            <Text>{t('packs.askAI')}</Text>
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onPress={handleSharePack}
            accessibilityLabel={t('packs.share')}
          >
            <Icon name="share-variant-outline" size={20} />
          </Button>
          <View testID={testIds.packs.moreActionsBtn}>
            <OverflowMenu actions={overflowActions} accessibilityLabel={t('common.more')} />
          </View>
        </View>

        {/* Weight summary, the way Health and Fit lead with the headline numbers */}
        <SectionHeader title={t('packs.weight')} />
        <StatGrid
          stats={[
            { key: 'base', label: t('packs.base'), value: formatGrams(analysis.baseGrams) },
            analysis.wornGrams > 0 && {
              key: 'worn',
              label: t('packs.filterWorn'),
              value: formatGrams(analysis.wornGrams),
            },
            analysis.consumableGrams > 0 && {
              key: 'consumable',
              label: t('packs.filterConsumable'),
              value: formatGrams(analysis.consumableGrams),
            },
            { key: 'total', label: t('packs.total'), value: formatGrams(analysis.totalGrams) },
          ]}
        />
        {analysis.slices.length > 0 ? (
          <Pressable
            onPress={() =>
              router.push({ pathname: '/weight-analysis/[id]', params: { id: pack.id } })
            }
            android_ripple={{ color: colors.grey5 }}
            className="mx-4 mt-2 gap-3 rounded-xl px-4 py-3"
            style={{ backgroundColor: colors.card }}
            accessibilityRole="button"
            testID={testIds.weightAnalysis.packLink}
          >
            <WeightSplitBar
              height={8}
              segments={analysis.slices.map((slice) => ({ key: slice.name, grams: slice.grams }))}
            />
            <View className="flex-row flex-wrap gap-x-4 gap-y-1">
              {analysis.slices.map((slice, index) => (
                <View key={slice.name} className="flex-row items-center gap-1.5">
                  <View
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: palette[Math.min(index, palette.length - 1)] }}
                  />
                  <Text variant="caption1" className="text-muted-foreground">
                    {slice.name} {formatShare(slice.share)}
                  </Text>
                </View>
              ))}
            </View>
            <View className="flex-row items-center justify-between">
              <Text variant="subhead" className="font-medium text-primary">
                {t('weightAnalysis.seeBreakdown')}
              </Text>
              <Icon name="chevron-right" size={20} color={colors.primary} />
            </View>
          </Pressable>
        ) : null}

        {!isPackingMode && packingProgress.packed > 0 ? (
          <View
            className="mx-4 mt-2 gap-2 rounded-xl px-4 py-3"
            style={{ backgroundColor: colors.card }}
          >
            <View className="flex-row items-center justify-between">
              <Text variant="subhead" className="font-medium">
                {t('packs.packingProgress')}
              </Text>
              <Text variant="footnote" className="text-muted-foreground">
                {t('packs.packedOf', {
                  packed: packingProgress.packed,
                  total: packingProgress.total,
                })}
              </Text>
            </View>
            <LinearProgress value={packingProgress.percentage} />
          </View>
        ) : null}

        {/* Items, grouped by category with each group's subtotal */}
        <SectionHeader title={t('packs.itemsCount', { count: itemCount })} />
        {itemCount > 0 ? (
          <View className="px-4 pb-2">
            <SegmentedControl
              values={filterLabels}
              selectedIndex={selectedFilterIndex}
              onIndexChange={(index) => setActiveTab(filterValues[index] ?? DEFAULT_TAB)}
            />
          </View>
        ) : null}
        {groups.length > 0 ? (
          groups.map((group) => (
            <View key={group.name}>
              <View className="flex-row items-baseline justify-between px-4 pt-4 pb-2">
                <Text variant="subhead" className="font-medium">
                  {group.name}
                </Text>
                <Text variant="footnote" className="text-muted-foreground">
                  {t('packs.groupSummary', {
                    count: group.items.length,
                    weight: formatGrams(group.grams),
                  })}
                </Text>
              </View>
              <View className="px-4">
                {group.items.map(({ item }) => (
                  <PackItemCard
                    key={item.id}
                    item={item}
                    dimOnSelect={isPackingMode && !!packedItems[item.id]}
                    {...(isPackingMode
                      ? { onSelect: handleItemSelect, selected: !!packedItems[item.id] }
                      : { onPress: handleItemPress })}
                  />
                ))}
              </View>
            </View>
          ))
        ) : itemCount === 0 ? (
          <EmptyState
            icon="bag-personal-outline"
            title={t('packs.emptyPackTitle')}
            body={isOwnedByUser ? t('packs.emptyPackBody') : undefined}
          />
        ) : (
          <View className="items-center p-8">
            <Text variant="body" className="text-muted-foreground">
              {t('packs.noItemsInFilter')}
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Packing mode: an MD3 bottom app bar with progress and the save action */}
      {isPackingMode ? (
        <View
          className="absolute right-0 bottom-0 left-0 gap-2 px-4 pt-3 pb-3"
          style={{ backgroundColor: colors.card, elevation: 3 }}
        >
          <LinearProgress value={packingProgress.percentage} />
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-1">
              <Pressable
                onPress={handleExitPackingMode}
                className="h-12 w-12 items-center justify-center"
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
              >
                <Icon name="close" size={24} color={colors.grey2} />
              </Pressable>
              <Text variant="subhead" className="text-muted-foreground">
                {t('packs.packedOf', {
                  packed: packingProgress.packed,
                  total: packingProgress.total,
                })}
              </Text>
            </View>
            <View className="flex-row items-center gap-2">
              <Button variant="plain" onPress={handleResetPackingMode}>
                <Text>{t('packs.reset')}</Text>
              </Button>
              <Button variant="primary" onPress={handleSavePackingMode}>
                <Text>{t('common.save')}</Text>
              </Button>
            </View>
          </View>
        </View>
      ) : isOwnedByUser ? (
        <ExtendedFab
          icon="plus"
          label={t('packs.addItem')}
          onPress={handleAddItem}
          testID={testIds.packs.addItemBtn}
        />
      ) : null}

      {isOwnedByUser ? (
        <SharePackSheet
          sheetRef={shareSheetRef}
          name={pack.name}
          itemCount={pack.items?.length ?? 0}
          isPublic={pack.isPublic}
          onChangeAccess={handleChangeAccess}
          onShareLink={() => {
            shareSheetRef.current?.dismiss();
            void shareLink();
          }}
        />
      ) : null}

      {/* Add Item Options Sheet */}
      <AddPackItemActions ref={addItemActionsRef} packId={pack.id} />

      {/* Gap Analysis Flow*/}
      <ActivityPicker
        title="Select Activity"
        subtitle="Choose the activity type for more accurate gear recommendations."
        open={isActivityPickerOpen}
        onClose={() => setIsActivityPickerOpen(false)}
        skipText="Skip"
        onSkip={handleActivitySkip}
        selectText="Continue"
        onSelect={handleActivitySelect}
        defaultActivity={pack.category}
      />
      <LocationPicker
        subtitle="Get enhanced analysis with weather and terrain data."
        title="Select Location"
        open={isLocationPickerOpen}
        onClose={() => setIsLocationPickerOpen(false)}
        skipText={selectedActivity ? 'Skip' : undefined} // Only allow skip if activity was selected
        onSkip={selectedActivity ? handleLocationSelect : undefined} // Only allow skip if activity was selected
        selectText="Continue"
        onSelect={handleLocationSelect}
      />
      <GapAnalysisModal
        visible={isGapAnalysisModalVisible}
        onClose={() => setIsGapAnalysisModalVisible(false)}
        pack={pack}
        location={location?.name}
        activity={selectedActivity}
        analysis={gapAnalysis ?? null}
        isLoading={isAnalyzing}
        isError={isAnalysisError}
        onRetry={handleRetryAnalysis}
      />
    </SafeAreaView>
  );
}

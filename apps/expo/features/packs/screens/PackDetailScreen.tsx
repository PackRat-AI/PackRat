import { isDefined } from '@packrat/guards';
import { Sheet, SheetView, useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import * as Burnt from 'burnt';
import { appAlert } from 'expo-app/app/_layout';
import { devSkipAutoAnalyzeAtom } from 'expo-app/atoms/devAtoms';
import { Icon } from 'expo-app/components/Icon';
import { Chip } from 'expo-app/components/initial/Chip';
import { WeightBadge } from 'expo-app/components/initial/WeightBadge';
import { isAuthed } from 'expo-app/features/auth/store';
import { ActivityPicker } from 'expo-app/features/packs/components/ActivityPicker';
import { GapAnalysisModal } from 'expo-app/features/packs/components/GapAnalysisModal';
import { PackItemCard } from 'expo-app/features/packs/components/PackItemCard';
import { LocationPicker } from 'expo-app/features/weather/components';
import type { WeatherLocation } from 'expo-app/features/weather/types';
import { cn } from 'expo-app/lib/cn';
import { useBottomSheetAction } from 'expo-app/lib/hooks/useBottomSheetAction';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { obs } from 'expo-app/lib/store';
import { testIds } from 'expo-app/lib/testIds';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAtomValue } from 'jotai';
import { useMemo, useState } from 'react';
import { Image, Platform, ScrollView, Share, TouchableOpacity, View } from 'react-native';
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
import { storeHasSeededItems } from '../utils/seededOwnCopy';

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

  // A fresh copy from Duplicate is seeded into the query before the store has all its items. Keep
  // showing the seeded copy until the store catches up, then stay on the store for good.
  const [storeCaughtUp, setStoreCaughtUp] = useState(false);
  const storeReady =
    isOwnedByUser &&
    (storeCaughtUp ||
      storeHasSeededItems({
        storeItemCount: packFromStore.items.length,
        seededItemCount: packFromApi ? (packFromApi.items?.length ?? 0) : undefined,
      }));
  if (storeReady && !storeCaughtUp) setStoreCaughtUp(true);

  // safe-cast: pack is guaranteed non-undefined by the early-return guard below;
  // TypeScript cannot track narrowing across the closure boundary.
  const pack = (storeReady ? packFromStore : packFromApi) as Pack;

  const { colors } = useColorScheme();

  const bottomSheetRef = useSheetRef();
  const addItemActionsRef = useSheetRef();
  const shareSheetRef = useSheetRef();

  const { run: runBottomSheetAction, handleDismiss: handleBottomSheetDismiss } =
    useBottomSheetAction(bottomSheetRef);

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

  const PROGRESS_LOW_THRESHOLD = 33;
  const PROGRESS_MID_THRESHOLD = 67;

  const packingProgress = useMemo(() => {
    const totalItems = pack?.items?.length || 0;
    const packedCount = Object.values(packedItems).filter(Boolean).length;
    const percentage = totalItems > 0 ? Math.round((packedCount / totalItems) * 100) : 0;
    return { packed: packedCount, total: totalItems, percentage };
  }, [pack?.items?.length, packedItems]);

  const getProgressBarColor = (percentage: number) => {
    if (percentage < PROGRESS_LOW_THRESHOLD) return 'bg-destructive';
    if (percentage < PROGRESS_MID_THRESHOLD) return 'bg-amber-500';
    return 'bg-green-500';
  };

  const getProgressTextColor = (percentage: number) => {
    if (percentage < PROGRESS_LOW_THRESHOLD) return 'text-destructive';
    if (percentage < PROGRESS_MID_THRESHOLD) return 'text-amber-500';
    return 'text-green-500';
  };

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

  const handleMoreActionsPress = () => {
    bottomSheetRef.current?.present();
  };

  const filteredItems = getFilteredItems();

  const getTabStyle = (tab: string) =>
    cn('flex-1 items-center py-4', activeTab === tab ? 'border-b-2 border-primary' : '');

  const getTabTextStyle = (tab: string) =>
    cn(activeTab === tab ? 'text-primary' : 'text-muted-foreground');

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

  // Prepare bottom sheet actions with consistent structure
  const actions = [
    {
      key: 'ask-ai',
      label: 'Ask AI',
      icon: <Icon size={20} name="message-outline" color={colors.foreground} />,
      onPress: handleAskAI,
      show: true,
      variant: 'secondary' as const,
      disabled: false,
    },
    {
      key: 'add-item',
      label: 'Add Item',
      icon: (
        <Icon
          size={20}
          materialIcon={{ type: 'MaterialCommunityIcons', name: 'cube-outline' }}
          ios={{ name: 'backpack' }}
          color={colors.foreground}
        />
      ),
      onPress: handleAddItem,
      show: isOwnedByUser,
      variant: 'secondary' as const,
      disabled: false,
    },
    {
      key: 'packing',
      label: isPackingMode ? 'Done Packing' : 'Start Packing',
      icon: (
        <Icon
          size={20}
          materialIcon={{ type: 'MaterialCommunityIcons', name: 'bag-personal-outline' }}
          ios={{ name: 'backpack' }}
          color={isPackingMode ? '#fff' : colors.foreground}
        />
      ),
      onPress: handleTogglePackingMode,
      show: isOwnedByUser,
      variant: isPackingMode ? ('primary' as const) : ('secondary' as const),
      disabled: false,
    },
    {
      key: 'analyze',
      label: isAnalyzing ? 'Analyzing...' : 'Analyze Gaps',
      icon: (
        <Icon
          size={20}
          ios={{ name: 'text.viewfinder' }}
          materialIcon={{ type: 'MaterialCommunityIcons', name: 'magnify-scan' }}
          color={colors.foreground}
        />
      ),
      onPress: handleAnalyzeGapsPress,
      show: isOwnedByUser,
      variant: 'secondary' as const,
      disabled: isAnalyzing,
    },
  ];

  type ActionItem = {
    key: string;
    label: string;
    icon: React.ReactNode;
    onPress: () => void;
    show: boolean;
    variant: 'primary' | 'secondary';
    disabled: boolean;
  };

  type PlaceholderItem = {
    key: string;
    placeholder: true;
  };

  const visibleActions = actions.filter((a) => a.show);
  const normalizedActions: (ActionItem | PlaceholderItem)[] = [...visibleActions];
  if (normalizedActions.length % 2 === 1) {
    normalizedActions.push({ key: '__placeholder__', placeholder: true });
  }

  const actionBtnClass = 'w-full h-14 flex-row items-center justify-start gap-2';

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

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <ScrollView stickyHeaderIndices={[2]} contentContainerClassName="pb-24">
        {pack.image && (
          <Image
            source={{ uri: pack.image }}
            className="h-48 w-full"
            resizeMode="cover"
            style={Platform.select({ web: { width: '100%', height: 192 } })}
          />
        )}

        {/* Header */}
        <View className="mb-4 p-4">
          <View className="mb-2 flex-row items-start justify-between">
            <Text className="flex-1 text-2xl font-bold text-foreground">{pack.name}</Text>
            <Button variant="plain" size="icon" onPress={handleSharePack}>
              <Icon
                materialIcon={{ type: 'MaterialIcons', name: 'share' }}
                ios={{ name: 'square.and.arrow.up' }}
                size={22}
                color={colors.grey2}
              />
            </Button>
          </View>
          <View className="mb-2">
            {pack.category && <Text variant="footnote">{pack.category}</Text>}
          </View>

          {pack.description && (
            <Text wrap className="mb-4 text-muted-foreground">
              {pack.description}
            </Text>
          )}

          <View className="mb-4 flex-row justify-between">
            <View>
              <Text className="mb-1 text-xs uppercase text-muted-foreground">
                {t('packs.baseWeightLabelUpper')}
              </Text>
              <WeightBadge weight={pack.baseWeight || 0} unit="g" type="base" />
            </View>
            <View>
              <Text className="mb-1 text-xs uppercase text-muted-foreground">
                {t('packs.totalWeightLabelUpper')}
              </Text>
              <WeightBadge weight={pack.totalWeight || 0} unit="g" type="total" />
            </View>
            <View>
              <Text className="mb-1 text-xs uppercase text-muted-foreground">
                {t('packs.itemsCountLabelUpper')}
              </Text>
              <Chip textClassName="text-center text-xs" variant="secondary">
                {pack.items?.length || 0}
              </Chip>
            </View>
          </View>

          {(pack.items?.length ?? 0) > 0 ? (
            <TouchableOpacity
              onPress={() =>
                router.push({ pathname: '/weight-analysis/[id]', params: { id: pack.id } })
              }
              className="mb-4 flex-row items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
              accessibilityRole="button"
              testID={testIds.weightAnalysis.packLink}
            >
              <Icon name="chart-bar" size={20} color={colors.primary} />
              <Text className="flex-1 font-medium">{t('weightAnalysis.seeBreakdown')}</Text>
              <Icon name="chevron-right" size={17} color={colors.grey} />
            </TouchableOpacity>
          ) : null}

          {pack.tags && pack.tags.length > 0 && (
            <View className="flex-row flex-wrap">
              {pack.tags.map((tag) => (
                <Chip
                  key={tag}
                  className="mb-1 mr-2"
                  textClassName="text-xs text-center"
                  variant="outline"
                >
                  #{tag}
                </Chip>
              ))}
            </View>
          )}

          {/* Packing Progress Summary (visible when not in packing mode and progress exists) */}
          {!isPackingMode && packingProgress.packed > 0 && (
            <View className="mt-4 rounded-lg border border-border bg-card p-3">
              <View className="mb-2 flex-row items-center justify-between">
                <Text variant="subhead" className="font-medium">
                  Packing Progress
                </Text>
                <Text
                  variant="footnote"
                  className={getProgressTextColor(packingProgress.percentage)}
                >
                  {packingProgress.packed}/{packingProgress.total} items ·{' '}
                  {packingProgress.percentage}%
                </Text>
              </View>
              <View className="h-2 overflow-hidden rounded-full bg-muted">
                <View
                  className={cn(
                    'h-full rounded-full',
                    getProgressBarColor(packingProgress.percentage),
                  )}
                  style={{ width: `${packingProgress.percentage}%` }}
                />
              </View>
            </View>
          )}
        </View>

        {/* Actions */}
        <View className="p-4">
          <View className="gap-4 flex-row items-center">
            <Button
              variant="secondary"
              onPress={handleAskAI}
              className="flex-1"
              testID={testIds.packs.askAIBtn}
            >
              <Text>Ask AI</Text>
            </Button>

            {isOwnedByUser && (
              <Button variant="secondary" onPress={handleAddItem} testID={testIds.packs.addItemBtn}>
                <Text>Add Item</Text>
              </Button>
            )}

            {isOwnedByUser && (
              <Button
                variant="secondary"
                size="icon"
                onPress={handleMoreActionsPress}
                testID={testIds.packs.moreActionsBtn}
              >
                <Icon name="dots-horizontal" size={20} color={colors.grey2} />
              </Button>
            )}
          </View>
        </View>

        {/* Tabs */}
        <View className="flex-row bg-background border-b border-border">
          {isPackingMode ? (
            <>
              <TouchableOpacity className={getTabStyle('all')} onPress={() => setActiveTab('all')}>
                <Text className={getTabTextStyle('all')}>All</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={getTabStyle('unpacked')}
                onPress={() => setActiveTab('unpacked')}
              >
                <Text className={getTabTextStyle('unpacked')}>Unpacked</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={getTabStyle('packed')}
                onPress={() => setActiveTab('packed')}
              >
                <Text className={getTabTextStyle('packed')}>Packed</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity className={getTabStyle('all')} onPress={() => setActiveTab('all')}>
                <Text className={getTabTextStyle('all')}>All Items</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={getTabStyle('worn')}
                onPress={() => setActiveTab('worn')}
              >
                <Text className={getTabTextStyle('worn')}>Worn</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={getTabStyle('consumable')}
                onPress={() => setActiveTab('consumable')}
              >
                <Text className={getTabTextStyle('consumable')}>Consumable</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* Content */}
        <View>
          {filteredItems.length > 0 ? (
            <View className="p-4">
              {filteredItems.map((item) => (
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
          ) : (
            <View className="items-center justify-center p-4">
              <Text className="text-muted-foreground">No items found</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Packing Mode Toolbar */}
      {isPackingMode && (
        <View className="absolute border border-t-border bottom-0 left-0 right-0 px-4 py-3 bg-card border-b border-border">
          {/* Progress Bar */}
          <View className="mb-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <View
              className={cn('h-full rounded-full', getProgressBarColor(packingProgress.percentage))}
              style={{ width: `${packingProgress.percentage}%` }}
            />
          </View>
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              {/* Close Button */}
              <Button variant="plain" size="icon" onPress={handleExitPackingMode}>
                <Icon name="close" size={20} color={colors.grey2} />
              </Button>
              {/* Progress Text */}
              <Text variant="subhead" className="text-muted-foreground">
                {packingProgress.packed}/{packingProgress.total} packed ·{' '}
                <Text
                  variant="subhead"
                  className={getProgressTextColor(packingProgress.percentage)}
                >
                  {packingProgress.percentage}%
                </Text>
              </Text>
            </View>
            <View className="flex-row items-center gap-2">
              {/* Reset Button */}
              <Button variant="plain" onPress={handleResetPackingMode}>
                <Text>Reset</Text>
              </Button>
              {/* Save Button */}
              <Button variant="plain" onPress={handleSavePackingMode}>
                <Text>Save</Text>
              </Button>
            </View>
          </View>
        </View>
      )}

      {/* Bottom Sheet for More Actions */}
      <Sheet
        ref={bottomSheetRef}
        enableDynamicSizing
        enablePanDownToClose
        backgroundStyle={{ backgroundColor: colors.card }}
        onDismiss={handleBottomSheetDismiss}
      >
        <SheetView className="flex-1 px-4" style={{ flex: 1 }}>
          {/* Revamped consistent 2-column action layout */}
          <View className="flex-row flex-wrap -mx-1">
            {normalizedActions.map((action) => (
              <View key={action.key} className="w-1/2 px-1 mb-3">
                {'placeholder' in action ? (
                  <View className={actionBtnClass} />
                ) : (
                  <Button
                    variant={action.variant}
                    onPress={() => runBottomSheetAction(action.onPress)}
                    disabled={action.disabled}
                    className={actionBtnClass}
                  >
                    {action.icon}
                    <Text className="text-sm font-normal pr-8">{action.label}</Text>
                  </Button>
                )}
              </View>
            ))}
          </View>
        </SheetView>
      </Sheet>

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

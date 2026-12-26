import { use$ } from '@legendapp/state/react';
import { isDefined } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { showSnackbar } from '@packrat/ui/src/snackbar-host';
import { Text } from '@packrat/ui/src/text';
import { useQueryClient } from '@tanstack/react-query';
import { appAlert } from 'expo-app/app/_layout';
import { devSkipAutoAnalyzeAtom } from 'expo-app/atoms/devAtoms';
import { Icon } from 'expo-app/components/Icon';
import {
  EmptyState,
  LinearProgress,
  type OverflowAction,
  OverflowMenu,
  SectionHeader,
  TonalChip,
} from 'expo-app/components/md3';
import { useUser } from 'expo-app/features/auth/hooks/useUser';
import { isAuthed } from 'expo-app/features/auth/store';
import { ActivityPicker } from 'expo-app/features/packs/components/ActivityPicker';
import { GapAnalysisModal } from 'expo-app/features/packs/components/GapAnalysisModal';
import { PackItemCard } from 'expo-app/features/packs/components/PackItemCard';
import {
  MembersSheet,
  PackMembersRow,
  useMarkSharedPackViewed,
  usePackMembers,
  useSharedPackItemActions,
  useSharedPacksAvailable,
} from 'expo-app/features/shared-packs';
import { addedByLookup } from 'expo-app/features/shared-packs/utils/format';
import { ExtendedFab, FAB_CLEARANCE } from 'expo-app/features/trip-stats/components/StatsParts';
import { LocationPicker } from 'expo-app/features/weather/components';
import type { WeatherLocation } from 'expo-app/features/weather/types';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { obs } from 'expo-app/lib/store';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useAtomValue } from 'jotai';
import { useEffect, useMemo, useState } from 'react';
import { Image, RefreshControl, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AddPackItemActions from '../components/AddPackItemActions';
import { CategoryGroupedItems } from '../components/CategoryGroupedItems';
import { SharePackSheet } from '../components/SharePackSheet';
import { WeightSummary } from '../components/WeightSummary';
import {
  PackUnavailableError,
  useDeletePack,
  usePackDetailsFromApi,
  usePackDetailsFromStore,
  usePackGapAnalysis,
} from '../hooks';
import { useDuplicatePackAction } from '../hooks/useDuplicatePackAction';
import { usePackOwnershipCheck } from '../hooks/usePackOwnershipCheck';
import { packsStore } from '../store';
import { packingModeStore } from '../store/packingMode';
import type { Pack, PackCategory, PackItem } from '../types';
import { packLinkUrl } from '../utils/packLinkUrl';
import { isOwnSeededPack, storeHasSeededItems } from '../utils/seededOwnCopy';
import { computeWeightAnalysis } from '../utils/weightAnalysis';

export function PackDetailScreen() {
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const router = useRouter();
  const params = useLocalSearchParams();
  const id = (Array.isArray(params.id) ? params.id[0] : params.id) as string;

  const isOwnedByUser = usePackOwnershipCheck(id);
  const deletePack = useDeletePack();
  const navigation = useNavigation();
  const user = useUser();

  // Sharing: my role comes from the members endpoint, which 404s for anyone not in the pack.
  const { enabled: sharedPacksEnabled } = useSharedPacksAvailable();
  const membersQuery = usePackMembers({ packId: id, enabled: sharedPacksEnabled });
  const membership = membersQuery.data;
  const myRole = isOwnedByUser ? 'owner' : (membership?.myRole ?? null);
  const isMember = !isOwnedByUser && (myRole === 'editor' || myRole === 'viewer');
  const isViewer = !isOwnedByUser && myRole === 'viewer';
  const canEditItems = isOwnedByUser || myRole === 'editor';
  const isSharedPack = isMember || (membership?.members.length ?? 0) > 0;
  const canOpenSharing = sharedPacksEnabled && (isOwnedByUser || isMember);
  useMarkSharedPackViewed({ packId: id, active: isSharedPack });
  const sharedItemActions = useSharedPackItemActions(id);
  const membersSheetRef = useSheetRef();
  const [refreshing, setRefreshing] = useState(false);

  const DEFAULT_TAB = 'all';
  const [activeTab, setActiveTab] = useState(DEFAULT_TAB);
  const packedItems = use$(obs({ store: packingModeStore, id })) ?? {};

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

  // A fresh copy from Duplicate is seeded into the query before the store has all its items. Show
  // the seeded copy until the store catches up, then drop the seed so a later visit (after items
  // were edited or removed) never falls back to the stale copy.
  const storeReady =
    isOwnedByUser &&
    storeHasSeededItems({
      storeItemCount: packFromStore.items.length,
      seededItemCount: packFromApi ? (packFromApi.items?.length ?? 0) : undefined,
    });
  const queryClient = useQueryClient();
  const hasStaleSeed = storeReady && isDefined(packFromApi);
  useEffect(() => {
    if (hasStaleSeed) queryClient.removeQueries({ queryKey: ['pack', id], exact: true });
  }, [hasStaleSeed, queryClient, id]);

  // safe-cast: pack is guaranteed non-undefined by the early-return guard below;
  // TypeScript cannot track narrowing across the closure boundary.
  const pack = (storeReady ? packFromStore : packFromApi) as Pack;

  const { colors } = useColorScheme();
  const addItemActionsRef = useSheetRef();
  const shareSheetRef = useSheetRef();

  const handleItemPress = (item: PackItem) => {
    if (!item.id) return;
    router.push({
      pathname: `/item/[id]`,
      params: { id: item.id, packId: item.packId },
    });
  };

  const packingProgress = useMemo(() => {
    const totalItems = pack?.items?.length || 0;
    const packedCount = (pack?.items ?? []).filter((item) => packedItems[item.id]).length;
    const percentage = totalItems > 0 ? Math.round((packedCount / totalItems) * 100) : 0;
    return { packed: packedCount, total: totalItems, percentage };
  }, [pack?.items, packedItems]);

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

    switch (activeTab) {
      case 'worn':
        return pack.items.filter((item) => item.worn);
      case 'consumable':
        return pack.items.filter((item) => item.consumable);
      default:
        return pack.items;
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

  const myUserId = user?.id ?? null;
  const addedByOf = useMemo(() => {
    if (!isSharedPack || !membership) return null;
    return addedByLookup({ people: [membership.owner, ...membership.members], myUserId });
  }, [isSharedPack, membership, myUserId]);

  const addedByLabel = (item: PackItem): string | null => {
    if (!addedByOf) return null;
    // Items I added on this device before they synced carry no author yet.
    const adder =
      item.userId == null && isOwnedByUser ? { kind: 'you' as const } : addedByOf(item.userId);
    if (!adder) return null;
    return adder.kind === 'you'
      ? t('sharedPacks.detail.addedByYou')
      : t('sharedPacks.detail.addedBy', { name: adder.name });
  };

  const deleteSharedItem = (item: PackItem) =>
    sharedItemActions.deleteItem.mutate(item.id, {
      onError: () =>
        showAlert({
          title: t('sharedPacks.errors.title'),
          message: t('sharedPacks.errors.generic'),
        }),
    });

  const openSharing = () => {
    if (!isAuthed.peek()) {
      router.push({ pathname: '/auth', params: { redirectTo: `/pack/${id}` } });
      return;
    }
    membersSheetRef.current?.present();
  };

  // Copy into My Packs, then show the copy in place of the original. If the user left this pack
  // while the copy was made, replacing would swap out whatever screen they are on now; the copy
  // still appears in My Packs.
  const {
    canDuplicate,
    isDuplicating,
    duplicate: copyToMyPacks,
  } = useDuplicatePackAction({
    onDuplicated: (newPackId) => {
      if (!navigation.isFocused()) return;
      router.replace({ pathname: '/pack/[id]', params: { id: newPackId } });
    },
  });
  // A fresh copy is seeded into the pack query before the store pulls it down: it is already the
  // viewer's, so it must not offer to copy itself.
  const isOwnCopy = isOwnedByUser || isOwnSeededPack({ pack: packFromApi, userId: user?.id });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetch(), sharedPacksEnabled ? membersQuery.refetch() : null]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleLeft = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/shared-packs');
    // The app-wide host, so the message lands on whichever screen comes up.
    void showSnackbar({ message: t('sharedPacks.members.left', { name: pack.name }) });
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
    {
      key: 'share',
      icon: 'share-variant-outline',
      title: t('packs.share'),
      onPress: handleSharePack,
    },
    ...(canOpenSharing
      ? [
          {
            key: 'share-people',
            icon: 'account-multiple-plus-outline' as const,
            title: t('sharedPacks.detail.shareWithPeople'),
            onPress: openSharing,
          },
        ]
      : []),
    ...(!isOwnCopy && canDuplicate
      ? [
          {
            key: 'copy',
            icon: 'content-copy' as const,
            title: isDuplicating
              ? t('sharedPacks.detail.copying')
              : t('sharedPacks.detail.copyToMyPacks'),
            onPress: () => {
              if (!isDuplicating) void copyToMyPacks(id);
            },
          },
        ]
      : []),
    ...(isOwnedByUser
      ? [
          {
            key: 'analyze',
            icon: 'clipboard-search-outline' as const,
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
            icon: 'chart-donut' as const,
            title: t('weightAnalysis.seeBreakdown'),
            onPress: () =>
              router.push({ pathname: '/weight-analysis/[id]', params: { id: pack.id } }),
          },
        ]
      : []),
    ...(isOwnedByUser
      ? [
          {
            key: 'delete',
            icon: 'delete-outline' as const,
            title: t('common.delete'),
            destructive: true,
            onPress: () => confirmDelete(),
          },
        ]
      : []),
  ];

  const confirmDelete = () =>
    appAlert.current?.alert({
      title: t('packs.deletePack'),
      message: t('packs.deletePackConfirm'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => {
            deletePack(id);
            if (router.canGoBack()) router.back();
            else router.replace('/packs');
          },
        },
      ],
    });

  // Top app bar: Edit stays one tap away; everything else sits behind ⋮, as in Keep and Gmail.
  // Adding an item is the floating button, so the bar has no +.
  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <View className="flex-row items-center">
            {isOwnedByUser ? (
              <Button
                testID={testIds.packs.editBtn}
                variant="plain"
                size="icon"
                accessibilityLabel={t('common.edit')}
                onPress={() => router.push({ pathname: '/pack/[id]/edit', params: { id } })}
              >
                <Icon name="pencil-outline" color={colors.grey2} />
              </Button>
            ) : null}
            <View testID={testIds.packs.moreActionsBtn} className="pr-3">
              <OverflowMenu actions={overflowActions} accessibilityLabel={t('common.more')} />
            </View>
          </View>
        ),
      }}
    />
  );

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
  const itemCount = pack.items?.length ?? 0;
  const filterValues = ['all', 'worn', 'consumable'] as const;
  const filterLabels = [t('packs.filterAll'), t('packs.filterWorn'), t('packs.filterConsumable')];
  const packingLabel =
    packingProgress.packed === 0
      ? t('packs.startPacking')
      : packingProgress.packed >= packingProgress.total
        ? t('packs.reviewPacking')
        : t('packs.continuePacking');
  const selectedFilterIndex = Math.max(0, (filterValues as readonly string[]).indexOf(activeTab));

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      {header}
      <ScrollView
        {...appBarScroll}
        contentContainerStyle={{ paddingBottom: FAB_CLEARANCE + 24 }}
        refreshControl={
          isOwnedByUser ? undefined : (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              colors={[colors.primary]}
              progressBackgroundColor={colors.card}
            />
          )
        }
      >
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
            {isViewer ? (
              <TonalChip
                label={t('sharedPacks.detail.viewOnly')}
                icon="eye-outline"
                tone="primary"
              />
            ) : null}
          </View>
          {membership && isSharedPack ? (
            <PackMembersRow members={membership} onPress={openSharing} />
          ) : null}
          {pack.description ? (
            <Text wrap variant="body" className="text-muted-foreground">
              {pack.description}
            </Text>
          ) : null}
        </View>

        {/* Actions: one row of buttons, like an app's page on Google Play */}
        <View className="flex-row items-center gap-2 px-4 pt-4">
          {isOwnedByUser || isMember ? (
            <Button
              variant="tonal"
              className="flex-1"
              onPress={() => router.push({ pathname: '/pack/[id]/packing', params: { id } })}
              testID={testIds.packs.startPackingBtn}
            >
              <Icon name="bag-checked" size={18} />
              <Text>{packingLabel}</Text>
            </Button>
          ) : null}
          <Button
            variant="secondary"
            className={isOwnedByUser || isMember ? undefined : 'flex-1'}
            onPress={handleAskAI}
            testID={testIds.packs.askAIBtn}
          >
            <Icon name="creation-outline" size={18} />
            <Text>{t('packs.askAI')}</Text>
          </Button>
        </View>

        <SectionHeader title={t('packs.weight')} />
        <WeightSummary
          analysis={analysis}
          breakdownTestID={testIds.weightAnalysis.packLink}
          onOpenBreakdown={() =>
            router.push({ pathname: '/weight-analysis/[id]', params: { id: pack.id } })
          }
        />

        {packingProgress.packed > 0 ? (
          <View
            className="mx-4 mt-2 gap-2 rounded-xl px-4 py-3"
            style={{ backgroundColor: colors.card }}
          >
            <View className="flex-row items-center justify-between">
              <Text variant="subhead" className="font-medium">
                {t('packs.packingProgress')}
              </Text>
              <Text variant="footnote" className="text-muted-foreground">
                {`${t('packs.packedOf', {
                  packed: packingProgress.packed,
                  total: packingProgress.total,
                })} · ${packingProgress.percentage}%`}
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
        {filteredItems.length > 0 ? (
          <CategoryGroupedItems
            items={filteredItems}
            renderItem={(item) => (
              <PackItemCard
                key={item.id}
                item={item}
                onPress={handleItemPress}
                shared={
                  isSharedPack
                    ? {
                        addedByLabel: addedByLabel(item),
                        remote:
                          !isOwnedByUser && canEditItems
                            ? { onDelete: deleteSharedItem }
                            : undefined,
                      }
                    : undefined
                }
              />
            )}
          />
        ) : itemCount === 0 ? (
          <EmptyState
            icon="bag-personal-outline"
            title={t('packs.emptyPackTitle')}
            body={canEditItems ? t('packs.emptyPackBody') : undefined}
          />
        ) : (
          <View className="items-center p-8">
            <Text variant="body" className="text-muted-foreground">
              {t('packs.noItemsInFilter')}
            </Text>
          </View>
        )}
      </ScrollView>

      {canEditItems ? (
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
      <AddPackItemActions ref={addItemActionsRef} packId={pack.id} remote={!isOwnedByUser} />

      {canOpenSharing ? (
        <MembersSheet
          sheetRef={membersSheetRef}
          packId={pack.id}
          packName={pack.name}
          onLeft={handleLeft}
        />
      ) : null}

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

import { useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { showSnackbar } from '@packrat/ui/src/snackbar-host';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { EmptyState, SectionHeader } from 'expo-app/components/md3';
import { useAddCatalogItemToPack } from 'expo-app/features/catalog/hooks/useAddCatalogItemToPack';
import type { CatalogItem } from 'expo-app/features/catalog/types';
import { defaultCategory } from 'expo-app/features/catalog/utils/addToPack';
import { DestinationSearchView } from 'expo-app/features/packs/components/DestinationSearchView';
import { FullScreenDialogHeader } from 'expo-app/features/trip-stats/components/DialogParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useCurrentPlaceName } from 'expo-app/lib/hooks/useCurrentPlaceName';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChoiceDialog } from '../components/gap-analysis/ChoiceDialog';
import { GapAnalysisSkeleton } from '../components/gap-analysis/GapAnalysisSkeleton';
import { GapMatchSheet } from '../components/gap-analysis/GapMatchSheet';
import { GapRow } from '../components/gap-analysis/GapRow';
import { TripContextChips } from '../components/gap-analysis/TripContextChips';
import { useGapCatalogMatches, usePackDetailsFromStore, usePackGapAnalysis } from '../hooks';
import {
  activityForPack,
  DEFAULT_TRIP_LENGTH,
  GAP_ACTIVITIES,
  type GapActivity,
  groupGapsByPriority,
  initiallySelected,
  TRIP_LENGTH_DAYS,
  TRIP_LENGTHS,
  type TripLength,
  todayIsoDate,
} from '../utils/gapAnalysis';

/** i18n key of each activity's label under `packs.categories`. */
const ACTIVITY_LABEL_KEYS = Object.freeze({
  hiking: 'packs.categories.hiking',
  backpacking: 'packs.categories.backpacking',
  camping: 'packs.categories.camping',
  climbing: 'packs.categories.climbing',
  winter: 'packs.categories.winter',
  skiing: 'packs.categories.skiing',
  'water sports': 'packs.categories.waterSports',
  desert: 'packs.categories.desert',
} as const satisfies Record<GapActivity, string>);

interface TripContext {
  activity: GapActivity;
  destination: string | null;
  tripLength: TripLength;
}

/**
 * Gap analysis as an MD3 full-screen dialog: the trip as chips under the top app bar, the pack
 * checked against it, and the missing gear grouped by priority with catalog products ready to
 * tick and add in one action.
 */
export function GapAnalysisScreen() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const packId = params.id;
  const pack = usePackDetailsFromStore(packId);

  const defaultActivity = activityForPack(pack?.category);
  const [trip, setTrip] = useState<TripContext>({
    activity: defaultActivity,
    destination: null,
    tripLength: DEFAULT_TRIP_LENGTH,
  });
  const [dialog, setDialog] = useState<'activity' | 'tripLength' | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const { isLocating, locateCurrentPlace } = useCurrentPlaceName({ feature: 'gapAnalysis' });

  const analysis = usePackGapAnalysis();
  const gaps = analysis.data?.gaps ?? [];
  const matchResults = useGapCatalogMatches(gaps);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [chosen, setChosen] = useState<Record<number, CatalogItem>>({});
  const [sheetIndex, setSheetIndex] = useState<number | null>(null);
  const sheetRef = useSheetRef();

  const addToPack = useAddCatalogItemToPack();
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const hasItems = (pack?.items?.length ?? 0) > 0;
  const hasRun = !analysis.isIdle;

  const matchesFor = (index: number): CatalogItem[] => matchResults[index]?.data?.items ?? [];
  const matchFor = (index: number): CatalogItem | undefined =>
    chosen[index] ?? matchesFor(index)[0];

  const toAdd = [...selected].filter((index) => matchFor(index)).sort((a, b) => a - b);

  const run = (next: TripContext) => {
    setSelected(new Set());
    setChosen({});
    setAddError(null);
    Sentry.addBreadcrumb({
      category: 'gapAnalysis',
      message: 'Check pack against trip',
      level: 'info',
      data: { packId, activity: next.activity, tripLength: next.tripLength },
    });
    analysis.mutate(
      {
        packId,
        context: {
          destination: next.destination ?? undefined,
          tripType: next.activity,
          duration: TRIP_LENGTH_DAYS[next.tripLength],
          startDate: todayIsoDate(),
        },
      },
      { onSuccess: (data) => setSelected(initiallySelected(data.gaps)) },
    );
  };

  /** Changing the trip after a check runs it again for the new trip. */
  const updateTrip = (patch: Partial<TripContext>) => {
    const next = { ...trip, ...patch };
    setTrip(next);
    if (hasRun) run(next);
  };

  const toggle = (index: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const openMatches = (index: number) => {
    setSheetIndex(index);
    sheetRef.current?.present();
  };

  const chooseMatch = (item: CatalogItem) => {
    if (sheetIndex === null) return;
    const index = sheetIndex;
    setChosen((prev) => ({ ...prev, [index]: item }));
    setSelected((prev) => new Set(prev).add(index));
    sheetRef.current?.dismiss();
  };

  const selectPlace = (place: string) => {
    setIsSearchOpen(false);
    updateTrip({ destination: place });
  };

  const pickCurrentPlace = async () => {
    const place = await locateCurrentPlace();
    if (place) selectPlace(place);
  };

  const addSelected = async () => {
    if (!pack || toAdd.length === 0) return;
    setIsAdding(true);
    setAddError(null);
    const undos: Array<() => Promise<void>> = [];
    const failed: number[] = [];
    for (const index of toAdd) {
      const item = matchFor(index);
      const gap = gaps[index];
      if (!item || !gap) continue;
      try {
        undos.push(
          await addToPack({
            catalogItem: item,
            packId,
            quantity: 1,
            category: defaultCategory(item.categories),
            worn: gap.worn ?? false,
            consumable: gap.consumable ?? false,
            notes: '',
            addToGear: false,
          }),
        );
      } catch (error) {
        Sentry.captureException(error, {
          tags: { feature: 'gapAnalysis', action: 'addItem' },
          extra: { packId, catalogItemId: item.id },
        });
        failed.push(index);
      }
    }
    setIsAdding(false);

    if (failed.length > 0) {
      setSelected(new Set(failed));
      setAddError(
        t('gapAnalysis.addFailed', {
          names: failed.map((index) => matchFor(index)?.name ?? gaps[index]?.suggestion).join(', '),
        }),
      );
      return;
    }

    router.back();
    const result = await showSnackbar({
      message: t('gapAnalysis.added', { count: undos.length, pack: pack.name }),
      actionLabel: t('gapAnalysis.undo'),
    });
    if (result !== 'actionPerformed') return;
    try {
      for (const undo of undos) await undo();
    } catch (error) {
      Sentry.captureException(error, {
        tags: { feature: 'gapAnalysis', action: 'undoAdd' },
        extra: { packId },
      });
      void showSnackbar({ message: t('gapAnalysis.undoFailed') });
    }
  };

  const sections = groupGapsByPriority(gaps);
  const showResults = analysis.isSuccess && gaps.length > 0;
  const sheetGap = sheetIndex !== null ? gaps[sheetIndex] : undefined;

  const body = () => {
    if (!hasItems) {
      return (
        <View testID={testIds.gapAnalysis.emptyPackState} className="flex-1">
          <EmptyState
            icon="bag-personal-outline"
            title={t('gapAnalysis.emptyPackTitle')}
            body={t('gapAnalysis.emptyPackBody')}
          />
        </View>
      );
    }
    if (analysis.isPending) return <GapAnalysisSkeleton />;
    if (analysis.isError) {
      return (
        <View testID={testIds.gapAnalysis.errorState} className="flex-1">
          <EmptyState
            tone="error"
            icon="alert-circle-outline"
            title={t('gapAnalysis.errorTitle')}
            body={t('gapAnalysis.errorBody')}
            action={
              <Button
                variant="filled"
                onPress={() => run(trip)}
                testID={testIds.gapAnalysis.retryBtn}
              >
                <Icon name="refresh" size={18} color={colors.primaryForeground} />
                <Text>{t('gapAnalysis.tryAgain')}</Text>
              </Button>
            }
          />
        </View>
      );
    }
    if (analysis.isSuccess && gaps.length === 0) {
      return (
        <View testID={testIds.gapAnalysis.readyState} className="flex-1">
          <EmptyState
            icon="check-circle-outline"
            title={t('gapAnalysis.readyTitle')}
            body={analysis.data.summary || t('gapAnalysis.readyBody')}
            action={
              <Button
                variant="filled"
                onPress={() => router.back()}
                testID={testIds.gapAnalysis.doneBtn}
              >
                <Text>{t('gapAnalysis.done')}</Text>
              </Button>
            }
          />
        </View>
      );
    }
    if (showResults) {
      return (
        <View className="px-4 pt-2">
          {analysis.data.summary ? (
            <View
              testID={testIds.gapAnalysis.summary}
              className="flex-row gap-3 rounded-xl p-4"
              style={{ backgroundColor: colors.secondary }}
            >
              <Icon name="creation" size={24} color={colors.secondaryForeground} />
              <Text variant="body" className="flex-1" style={{ color: colors.secondaryForeground }}>
                {analysis.data.summary}
              </Text>
            </View>
          ) : null}
          {sections.map((section) => (
            <View key={section.priority} testID={testIds.gapAnalysis.section(section.priority)}>
              <SectionHeader
                title={t(`gapAnalysis.sections.${section.priority}`)}
                className="px-0"
              />
              {section.gaps.map(({ gap, index }) => (
                <GapRow
                  key={`${index}-${gap.suggestion}`}
                  index={index}
                  gap={gap}
                  match={matchFor(index)}
                  isLoadingMatch={matchResults[index]?.isLoading ?? false}
                  selected={selected.has(index) && Boolean(matchFor(index))}
                  onToggle={() => toggle(index)}
                  onPress={() => openMatches(index)}
                />
              ))}
            </View>
          ))}
        </View>
      );
    }
    return (
      <EmptyState
        icon="clipboard-search-outline"
        title={t('gapAnalysis.introTitle')}
        body={t('gapAnalysis.introBody')}
        action={
          <Button variant="filled" onPress={() => run(trip)} testID={testIds.gapAnalysis.runBtn}>
            <Icon name="creation" size={18} color={colors.primaryForeground} />
            <Text>{t('gapAnalysis.run')}</Text>
          </Button>
        }
      />
    );
  };

  return (
    <View className="flex-1 bg-background" testID={testIds.gapAnalysis.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <FullScreenDialogHeader
        title={t('gapAnalysis.title')}
        onClose={() => router.back()}
        closeTestID={testIds.gapAnalysis.close}
      />
      {hasItems ? (
        <View>
          <TripContextChips
            activityLabel={t(ACTIVITY_LABEL_KEYS[trip.activity])}
            activityIsDefault={trip.activity === defaultActivity}
            location={trip.destination}
            tripLengthLabel={t(`gapAnalysis.tripLengths.${trip.tripLength}`)}
            tripLengthIsDefault={trip.tripLength === DEFAULT_TRIP_LENGTH}
            disabled={analysis.isPending || isAdding}
            onActivityPress={() => setDialog('activity')}
            onLocationPress={() => setIsSearchOpen(true)}
            onLocationClear={() => updateTrip({ destination: null })}
            onTripLengthPress={() => setDialog('tripLength')}
          />
        </View>
      ) : null}

      <ScrollView
        className="flex-1"
        contentContainerClassName="flex-grow"
        contentContainerStyle={{ paddingBottom: showResults ? 24 : insets.bottom + 24 }}
      >
        {body()}
      </ScrollView>

      {showResults ? (
        <View
          className="gap-2 px-4 pt-3"
          style={{ paddingBottom: insets.bottom + 12, backgroundColor: colors.popover }}
        >
          {addError ? (
            <Text variant="subhead" className="text-destructive" accessibilityLiveRegion="polite">
              {addError}
            </Text>
          ) : null}
          <Button
            variant="filled"
            onPress={() => void addSelected()}
            disabled={toAdd.length === 0 || isAdding}
            testID={testIds.gapAnalysis.addBtn}
          >
            {isAdding ? <ActivityIndicator size="small" color={colors.primaryForeground} /> : null}
            <Text>
              {toAdd.length === 0
                ? t('gapAnalysis.addNone')
                : t('gapAnalysis.add', { count: toAdd.length })}
            </Text>
          </Button>
        </View>
      ) : null}

      <ChoiceDialog
        visible={dialog === 'activity'}
        title={t('gapAnalysis.activity')}
        options={GAP_ACTIVITIES.map((value) => ({ value, label: t(ACTIVITY_LABEL_KEYS[value]) }))}
        value={trip.activity}
        onSelect={(activity) => {
          setDialog(null);
          if (activity !== trip.activity) updateTrip({ activity });
        }}
        onDismiss={() => setDialog(null)}
      />
      <ChoiceDialog
        visible={dialog === 'tripLength'}
        title={t('gapAnalysis.tripLength')}
        options={TRIP_LENGTHS.map((value) => ({
          value,
          label: t(`gapAnalysis.tripLengths.${value}`),
        }))}
        value={trip.tripLength}
        onSelect={(tripLength) => {
          setDialog(null);
          if (tripLength !== trip.tripLength) updateTrip({ tripLength });
        }}
        onDismiss={() => setDialog(null)}
      />
      <DestinationSearchView
        visible={isSearchOpen}
        isLocating={isLocating}
        onClose={() => setIsSearchOpen(false)}
        onPlaceSelected={selectPlace}
        onCurrentLocationPress={() => void pickCurrentPlace()}
      />
      <GapMatchSheet
        ref={sheetRef}
        suggestion={sheetGap?.suggestion ?? ''}
        matches={sheetIndex !== null ? matchesFor(sheetIndex) : []}
        chosenId={sheetIndex !== null ? matchFor(sheetIndex)?.id : undefined}
        onChoose={chooseMatch}
      />
    </View>
  );
}

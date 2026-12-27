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
import { useTrips } from 'expo-app/features/trips/hooks/useTrips';
import type { Trip } from 'expo-app/features/trips/types';
import { splitTripsByTiming } from 'expo-app/features/trips/utils/tripDateUtils';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useCurrentPlaceName } from 'expo-app/lib/hooks/useCurrentPlaceName';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GapAnalysisSkeleton } from '../components/gap-analysis/GapAnalysisSkeleton';
import { GapInfoSheet } from '../components/gap-analysis/GapInfoSheet';
import { GapMatchSheet } from '../components/gap-analysis/GapMatchSheet';
import { GapRow } from '../components/gap-analysis/GapRow';
import { ACTIVITY_LABEL_KEYS } from '../components/gap-analysis/labels';
import { TripChooser } from '../components/gap-analysis/TripChooser';
import { TripDetailsForm } from '../components/gap-analysis/TripDetailsForm';
import { useGapCatalogMatches, usePackDetailsFromStore, usePackGapAnalysis } from '../hooks';
import {
  activityForPack,
  activityForTrip,
  DEFAULT_TRIP_LENGTH,
  type GapActivity,
  groupGapsByPriority,
  initiallySelected,
  TRIP_LENGTH_DAYS,
  type TripLength,
  todayIsoDate,
  tripLengthForDates,
} from '../utils/gapAnalysis';

interface TripContext {
  activity: GapActivity;
  destination: string | null;
  tripLength: TripLength;
}

/** A planned trip's details over the form's current ones, keeping any the trip doesn't set. */
function contextFromTrip({ source, base }: { source: Trip; base: TripContext }): TripContext {
  return {
    activity: activityForTrip(source.activity) ?? base.activity,
    destination: source.location?.name ?? base.destination,
    tripLength: tripLengthForDates(source) ?? base.tripLength,
  };
}

type Step = 'choose' | 'details' | 'results';

/**
 * Gap analysis as an MD3 full-screen dialog, trip first. From a pack it opens on a choice: enter
 * the trip's details by hand, or tap one of the user's upcoming trips to run the check straight
 * away. From a trip it skips straight to the results, since the trip already says everything the
 * check needs. Results summarise the trip at the top with an Edit back to the trip step; rows are
 * ticked as a whole and added in one action.
 */
export function GapAnalysisScreen() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  /** `tripId` when opened from a trip: its details fill the form. */
  const params = useLocalSearchParams<{ id: string; tripId?: string }>();
  const packId = params.id;
  const pack = usePackDetailsFromStore(packId);
  const trips = useTrips();
  const upcomingTrips = useMemo(() => splitTripsByTiming({ trips }).upcoming, [trips]);

  const openedFromTrip = useMemo(
    () => trips.find((item) => item.id === params.tripId) ?? null,
    [trips, params.tripId],
  );
  /** Where Edit and back from the results return to. */
  const inputStep: Exclude<Step, 'results'> = upcomingTrips.length > 0 ? 'choose' : 'details';
  const [step, setStep] = useState<Step>(() => (openedFromTrip ? 'results' : inputStep));
  const [plannedTrip, setPlannedTrip] = useState<Trip | null>(openedFromTrip);
  const [trip, setTrip] = useState<TripContext>(() => {
    const base: TripContext = {
      activity: activityForPack(pack?.category),
      destination: null,
      tripLength: DEFAULT_TRIP_LENGTH,
    };
    return openedFromTrip ? contextFromTrip({ source: openedFromTrip, base }) : base;
  });
  const infoSheetRef = useSheetRef();
  const [infoIndex, setInfoIndex] = useState<number | null>(null);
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

  // Back steps through the dialog as Edit does: results to the trip step, details to the trip
  // list. Opened from a trip, back from the results closes, since that is where it started.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step === 'results' && !openedFromTrip) {
          setStep(inputStep);
          return true;
        }
        if (step === 'details' && upcomingTrips.length > 0) {
          setStep('choose');
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [step, openedFromTrip, inputStep, upcomingTrips.length]),
  );

  const matchesFor = (index: number): CatalogItem[] => matchResults[index]?.data?.items ?? [];
  const matchFor = (index: number): CatalogItem | undefined =>
    chosen[index] ?? matchesFor(index)[0];

  const toAdd = [...selected].filter((index) => matchFor(index)).sort((a, b) => a - b);

  const run = (context: TripContext = trip, source: Trip | null = plannedTrip) => {
    setStep('results');
    setSelected(new Set());
    setChosen({});
    setAddError(null);
    Sentry.addBreadcrumb({
      category: 'gapAnalysis',
      message: 'Check pack against trip',
      level: 'info',
      data: { packId, activity: context.activity, tripLength: context.tripLength },
    });
    analysis.mutate(
      {
        packId,
        context: {
          destination: context.destination ?? undefined,
          tripType: context.activity,
          duration: TRIP_LENGTH_DAYS[context.tripLength],
          startDate: source?.startDate?.slice(0, 10) ?? todayIsoDate(),
          endDate: source?.endDate?.slice(0, 10),
        },
      },
      { onSuccess: (data) => setSelected(initiallySelected(data.gaps)) },
    );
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

  // Opened from a trip, the check runs as soon as the screen opens.
  const hasAutoRun = useRef(false);
  useEffect(() => {
    if (hasAutoRun.current || !openedFromTrip || !hasItems) return;
    hasAutoRun.current = true;
    run();
  });

  const pickTrip = (picked: Trip) => {
    const context = contextFromTrip({ source: picked, base: trip });
    setPlannedTrip(picked);
    setTrip(context);
    run(context, picked);
  };

  const enterDetails = () => {
    setPlannedTrip(null);
    setStep('details');
  };

  const openInfo = (index: number) => {
    setInfoIndex(index);
    infoSheetRef.current?.present();
  };

  const selectPlace = (place: string) => {
    setIsSearchOpen(false);
    setTrip((prev) => ({ ...prev, destination: place }));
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
  const showList = step === 'results' && analysis.isSuccess && gaps.length > 0;
  const sheetGap = sheetIndex !== null ? gaps[sheetIndex] : undefined;
  const tripSummary = [
    plannedTrip?.name,
    t(ACTIVITY_LABEL_KEYS[trip.activity]),
    trip.destination,
    t(`gapAnalysis.tripLengths.${trip.tripLength}`),
  ]
    .filter(Boolean)
    .join(' · ');

  const results = () => {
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
              <Button variant="filled" onPress={() => run()} testID={testIds.gapAnalysis.retryBtn}>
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
    if (!analysis.isSuccess) return null;
    return (
      <View>
        {analysis.data.summary ? (
          <View
            testID={testIds.gapAnalysis.summary}
            className="mx-4 mt-2 flex-row gap-3 rounded-xl p-4"
            style={{ backgroundColor: colors.card }}
          >
            <Icon name="creation" size={24} color={colors.primary} />
            <Text variant="body" className="flex-1">
              {analysis.data.summary}
            </Text>
          </View>
        ) : null}
        {sections.map((section) => (
          <View key={section.priority} testID={testIds.gapAnalysis.section(section.priority)}>
            <SectionHeader title={t(`gapAnalysis.sections.${section.priority}`)} />
            {section.gaps.map(({ gap, index }) => (
              <GapRow
                key={`${index}-${gap.suggestion}`}
                index={index}
                gap={gap}
                match={matchFor(index)}
                isLoadingMatch={matchResults[index]?.isLoading ?? false}
                hasAlternatives={matchesFor(index).length > 1}
                selected={selected.has(index) && Boolean(matchFor(index))}
                onToggle={() => toggle(index)}
                onSwap={() => openMatches(index)}
                onInfo={() => openInfo(index)}
              />
            ))}
          </View>
        ))}
      </View>
    );
  };

  const bottomBar = (children: ReactNode) => (
    <View
      className="gap-2 px-4 pt-3"
      style={{ paddingBottom: insets.bottom + 12, backgroundColor: colors.popover }}
    >
      {children}
    </View>
  );

  return (
    <View className="flex-1 bg-background" testID={testIds.gapAnalysis.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <FullScreenDialogHeader
        title={t('gapAnalysis.title')}
        onClose={() => router.back()}
        closeTestID={testIds.gapAnalysis.close}
      />

      {!hasItems ? (
        <View testID={testIds.gapAnalysis.emptyPackState} className="flex-1">
          <EmptyState
            icon="bag-personal-outline"
            title={t('gapAnalysis.emptyPackTitle')}
            body={t('gapAnalysis.emptyPackBody')}
          />
        </View>
      ) : step === 'choose' ? (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        >
          <TripChooser
            packName={pack?.name ?? ''}
            trips={upcomingTrips}
            onPick={pickTrip}
            onEnterDetails={enterDetails}
          />
        </ScrollView>
      ) : step === 'details' ? (
        <>
          <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 24 }}>
            <TripDetailsForm
              packName={pack?.name ?? ''}
              activity={trip.activity}
              destination={trip.destination}
              tripLength={trip.tripLength}
              onActivityChange={(activity) => setTrip((prev) => ({ ...prev, activity }))}
              onLocationPress={() => setIsSearchOpen(true)}
              onLocationClear={() => setTrip((prev) => ({ ...prev, destination: null }))}
              onTripLengthChange={(tripLength) => setTrip((prev) => ({ ...prev, tripLength }))}
            />
          </ScrollView>
          {bottomBar(
            <Button variant="filled" onPress={() => run()} testID={testIds.gapAnalysis.runBtn}>
              <Icon name="creation" size={18} color={colors.primaryForeground} />
              <Text>{t('gapAnalysis.run')}</Text>
            </Button>,
          )}
        </>
      ) : (
        <>
          <View
            className="min-h-14 flex-row items-center gap-3 pl-4 pr-2"
            testID={testIds.gapAnalysis.tripSummary}
          >
            <Icon name="map-marker-path" size={24} color={colors.grey2} />
            <Text variant="body" className="flex-1" numberOfLines={1}>
              {tripSummary}
            </Text>
            <Button
              variant="text"
              onPress={() => setStep(inputStep)}
              disabled={analysis.isPending || isAdding}
              testID={testIds.gapAnalysis.editTripBtn}
            >
              <Text>{t('gapAnalysis.editTrip')}</Text>
            </Button>
          </View>
          <ScrollView
            className="flex-1"
            contentContainerClassName="flex-grow"
            contentContainerStyle={{ paddingBottom: showList ? 24 : insets.bottom + 24 }}
          >
            {results()}
          </ScrollView>
          {showList
            ? bottomBar(
                <>
                  {addError ? (
                    <Text
                      variant="subhead"
                      className="text-destructive"
                      accessibilityLiveRegion="polite"
                    >
                      {addError}
                    </Text>
                  ) : null}
                  <Button
                    variant="filled"
                    onPress={() => void addSelected()}
                    disabled={toAdd.length === 0 || isAdding}
                    testID={testIds.gapAnalysis.addBtn}
                  >
                    {isAdding ? (
                      <ActivityIndicator size="small" color={colors.primaryForeground} />
                    ) : null}
                    <Text>
                      {toAdd.length === 0
                        ? t('gapAnalysis.addNone')
                        : t('gapAnalysis.add', { count: toAdd.length })}
                    </Text>
                  </Button>
                </>,
              )
            : null}
        </>
      )}

      <DestinationSearchView
        visible={isSearchOpen}
        isLocating={isLocating}
        onClose={() => setIsSearchOpen(false)}
        onPlaceSelected={selectPlace}
        onCurrentLocationPress={() => void pickCurrentPlace()}
      />
      <GapInfoSheet ref={infoSheetRef} gap={infoIndex !== null ? gaps[infoIndex] : undefined} />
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

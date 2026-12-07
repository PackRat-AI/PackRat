import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { Text } from '@packrat/ui/src/text';
import {
  ListCard,
  MetaRow,
  type OverflowAction,
  OverflowMenu,
  TonalChip,
} from 'expo-app/components/md3';
import { usePackingProgress } from 'expo-app/features/packs/hooks/usePackingProgress';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { View } from 'react-native';
import { useDeleteTrip } from '../hooks/useDeleteTrip';
import type { Trip } from '../types';
import { countdownLabel, isTripUnderway } from '../utils/tripDateUtils';

interface TripCardProps {
  trip: Trip;
  onPress?: (trip: Trip) => void;
  /** A trail report on this trip the hiker hasn't read. */
  hasUnreadReport?: boolean;
  /** A weather alert at the destination the user hasn't seen on this trip. */
  hasUnreadWeatherAlert?: boolean;
  /** Shows the countdown and how much of the trip's pack is packed. */
  showUpcomingStatus?: boolean;
}

function getTripDurationDays({
  startDate,
  endDate,
}: {
  startDate?: string;
  endDate?: string;
}): number | null {
  if (!startDate || !endDate) return null;
  const diffMs = new Date(endDate).getTime() - new Date(startDate).getTime();
  if (diffMs < 0) return null;
  return Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1;
}

function formatShortDate(isoString?: string): string {
  if (!isoString) return '';
  return new Date(isoString).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * A trip in a list. A calendar tile leads, the way Google Calendar and Apple's Wallet passes
 * anchor an event on its date; then the name, place and date range, status chips, and for an
 * upcoming trip the countdown and how much of its pack is packed.
 */
export function TripCard({
  trip,
  onPress,
  hasUnreadReport = false,
  hasUnreadWeatherAlert = false,
  showUpcomingStatus = false,
}: TripCardProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const deleteTrip = useDeleteTrip();
  const alertRef = useRef<AlertMethods>(null);
  const enableTripStats = useFeatureFlag('enableTripStats');
  const durationDays = getTripDurationDays({ startDate: trip.startDate, endDate: trip.endDate });

  const actions: OverflowAction[] = [
    {
      key: 'edit',
      title: t('common.edit'),
      onPress: () => router.push({ pathname: '/trip/[id]/edit', params: { id: trip.id } }),
    },
    {
      key: 'delete',
      title: t('common.delete'),
      destructive: true,
      onPress: () =>
        alertRef.current?.alert({
          title: t('trips.deleteTrip'),
          message: t('trips.deleteTripConfirmation'),
          buttons: [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('common.delete'), style: 'destructive', onPress: () => deleteTrip(trip.id) },
          ],
        }),
    },
  ];

  const place = trip.location
    ? trip.location.name
      ? trip.location.name.split(',')[0]
      : `${trip.location.latitude.toFixed(3)}, ${trip.location.longitude.toFixed(3)}`
    : null;

  const dates =
    trip.startDate && trip.endDate
      ? `${formatShortDate(trip.startDate)} – ${formatShortDate(trip.endDate)}`
      : trip.startDate
        ? formatShortDate(trip.startDate)
        : null;

  const showNotInStats = enableTripStats && trip.excludedFromStats;

  return (
    <ListCard testID={testIds.trips.listItem(trip.name)} onPress={() => onPress?.(trip)}>
      <View className="flex-row items-start gap-4">
        <DateTile iso={trip.startDate} />
        <View className="flex-1 gap-1">
          <View className="flex-row items-start gap-2">
            <Text variant="callout" className="flex-1 font-medium" numberOfLines={2}>
              {trip.name}
            </Text>
            <OverflowMenu
              actions={actions}
              accessibilityLabel={`${t('common.more')} ${trip.name}`}
            />
          </View>
          <MetaRow
            items={[
              place ? { icon: 'map-marker-outline', label: place } : null,
              dates
                ? {
                    icon: 'calendar-blank-outline',
                    label:
                      durationDays !== null
                        ? `${dates} · ${t('trips.days', { count: durationDays })}`
                        : dates,
                  }
                : null,
            ]}
          />
          {hasUnreadWeatherAlert || hasUnreadReport || showNotInStats ? (
            <View className="mt-2 flex-row flex-wrap gap-2">
              {hasUnreadWeatherAlert ? (
                <TonalChip
                  tone="error"
                  icon="alert-outline"
                  label={t('trips.weather.alertLabel')}
                  testID={testIds.trips.weatherAlertLabel(trip.id)}
                />
              ) : null}
              {hasUnreadReport ? (
                <TonalChip
                  tone="primary"
                  icon="hiking"
                  label={t('trailConditions.newTrailReport')}
                  testID={testIds.trips.newTrailReportLabel(trip.id)}
                />
              ) : null}
              {showNotInStats ? (
                <TonalChip
                  icon="eye-off-outline"
                  label={t('tripStats.log.notInStats')}
                  testID={testIds.tripStats.notInStatsLabel(trip.id)}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
      {showUpcomingStatus ? <UpcomingStatus trip={trip} /> : null}
      <Alert title="" buttons={[]} ref={alertRef} />
    </ListCard>
  );
}

/** Month over day number on a tonal tile; a map pin when the trip has no date yet. */
function DateTile({ iso }: { iso?: string }) {
  const { colors } = useColorScheme();
  const date = iso ? new Date(iso) : null;
  return (
    <View
      className="items-center justify-center rounded-xl"
      style={{ width: 56, height: 56, backgroundColor: colors.secondary }}
    >
      {date ? (
        <>
          <Text
            variant="caption2"
            className="font-semibold uppercase"
            style={{ color: colors.secondaryForeground }}
          >
            {date.toLocaleDateString(undefined, { month: 'short' })}
          </Text>
          <Text
            variant="title3"
            className="font-semibold"
            style={{ color: colors.secondaryForeground }}
          >
            {date.getDate()}
          </Text>
        </>
      ) : (
        <Text variant="title3" style={{ color: colors.secondaryForeground }}>
          –
        </Text>
      )}
    </View>
  );
}

function UpcomingStatus({ trip }: { trip: Trip }) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const progress = usePackingProgress(trip.packId);
  const timing = isTripUnderway({ trip })
    ? t('trips.underway')
    : trip.startDate
      ? countdownLabel({ dateString: trip.startDate, t })
      : '';
  const showPacked = progress !== null && progress.total > 0;
  if (!timing && !showPacked) return null;

  return (
    <View
      className="mt-4 gap-2 rounded-lg px-3 py-2"
      style={{ backgroundColor: colors.background }}
      testID={testIds.trips.upcomingStatus(trip.id)}
    >
      <View className="flex-row items-center justify-between">
        {timing ? (
          <Text variant="footnote" className="font-semibold text-primary">
            {timing}
          </Text>
        ) : (
          <View />
        )}
        {showPacked ? (
          <Text variant="footnote" className="text-muted-foreground">
            {t('trips.packedCount', { packed: progress.packed, total: progress.total })}
          </Text>
        ) : null}
      </View>
      {showPacked ? (
        <View className="h-1 overflow-hidden rounded-full bg-primary/15">
          <View
            className="h-1 rounded-full bg-primary"
            style={{ width: `${Math.round((progress.packed / progress.total) * 100)}%` }}
          />
        </View>
      ) : null}
    </View>
  );
}

import { useActionSheet } from '@packrat/ui/src/action-sheet';
import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { Button } from '@packrat/ui/src/button';
import { Icon } from 'expo-app/components/Icon';
import { usePackingProgress } from 'expo-app/features/packs/hooks/usePackingProgress';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  const start = new Date(startDate);
  const end = new Date(endDate);
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return null;
  return Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1;
}

function formatShortDate(isoString?: string): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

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
  const { colors } = useColorScheme();
  const { showActionSheetWithOptions } = useActionSheet();
  const alertRef = useRef<AlertMethods>(null);
  const insets = useSafeAreaInsets();
  const enableTripStats = useFeatureFlag('enableTripStats');

  const durationDays = getTripDurationDays({ startDate: trip.startDate, endDate: trip.endDate });

  const handleActionsPress = () => {
    const options = [
      t('trips.viewDetails'),
      t('common.edit'),
      t('common.delete'),
      t('common.cancel'),
    ];
    const cancelButtonIndex = options.length - 1;
    const destructiveButtonIndex = 2; // Delete option index
    const editIndex = 1; // Edit option index

    showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex,
        destructiveButtonIndex,
        title: trip.name,
        message: trip.description || undefined,
        containerStyle: { backgroundColor: colors.card, paddingBottom: insets.bottom },
        textStyle: { color: colors.foreground },
        titleTextStyle: { color: colors.foreground, fontWeight: '600' },
        messageTextStyle: { color: colors.grey2 },
      },
      (selectedIndex) => {
        switch (selectedIndex) {
          case 0: // View Details
            onPress?.(trip);
            break;
          case editIndex: // Edit
            router.push({ pathname: '/trip/[id]/edit', params: { id: trip.id } });
            break;
          case destructiveButtonIndex: // Delete
            alertRef.current?.alert({
              title: t('trips.deleteTrip'),
              message: t('trips.deleteTripConfirmation'),
              buttons: [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('common.ok'), onPress: () => deleteTrip(trip.id) },
              ],
            });
            break;
        }
      },
    );
  };

  return (
    <Pressable
      className="mb-4 overflow-hidden rounded-xl bg-card border border-border"
      testID={testIds.trips.listItem(trip.name)}
      onPress={() => onPress?.(trip)}
    >
      <View className="p-4">
        {/* Header */}
        <View className="mb-2 flex-row items-start justify-between">
          <View className="flex-1">
            <Text className="text-lg font-semibold text-foreground">{trip.name}</Text>

            {/* Location */}
            {trip.location && (
              <View className="flex-row items-center mt-1">
                <Icon name="map-marker-outline" size={14} color={colors.primary} />
                <Text className="ml-1 text-sm text-muted-foreground">
                  {trip.location.name
                    ? trip.location.name.split(',')[0]
                    : `${trip.location.latitude.toFixed(3)}, ${trip.location.longitude.toFixed(3)}`}
                </Text>
              </View>
            )}
          </View>

          {/* Actions Button */}
          <Button variant="plain" size="icon" onPress={handleActionsPress}>
            <Icon name="dots-horizontal" size={20} color={colors.grey2} />
          </Button>
        </View>

        {hasUnreadWeatherAlert ? (
          <View
            className="mt-1 flex-row items-center"
            testID={testIds.trips.weatherAlertLabel(trip.id)}
          >
            <Icon name="alert" size={14} color={colors.destructive} />
            <Text className="ml-1 text-sm font-semibold" style={{ color: colors.destructive }}>
              {t('trips.weather.alertLabel')}
            </Text>
          </View>
        ) : null}

        {hasUnreadReport ? (
          <View
            className="mt-1 flex-row items-center"
            testID={testIds.trips.newTrailReportLabel(trip.id)}
          >
            <Icon name="hiking" size={14} color={colors.primary} />
            <Text className="ml-1 text-sm font-semibold text-primary">
              {t('trailConditions.newTrailReport')}
            </Text>
          </View>
        ) : null}

        {showUpcomingStatus ? <UpcomingStatus trip={trip} /> : null}

        {/* Description */}
        {trip.description && (
          <Text className="text-sm text-muted-foreground mt-2" numberOfLines={2}>
            {trip.description}
          </Text>
        )}

        {/* Dates & Duration */}
        {(trip.startDate || trip.endDate) && (
          <View className="mt-3 flex-row items-center flex-wrap gap-3">
            {trip.startDate && trip.endDate ? (
              <View className="flex-row items-center">
                <Icon
                  materialIcon={{ type: 'MaterialIcons', name: 'calendar-today' }}
                  ios={{ name: 'calendar' }}
                  size={13}
                  color={colors.grey2}
                />
                <Text className="ml-1 text-xs text-muted-foreground">
                  {formatShortDate(trip.startDate)} – {formatShortDate(trip.endDate)}
                </Text>
              </View>
            ) : trip.startDate ? (
              <View className="flex-row items-center">
                <Icon
                  materialIcon={{ type: 'MaterialIcons', name: 'calendar-today' }}
                  ios={{ name: 'calendar' }}
                  size={13}
                  color={colors.grey2}
                />
                <Text className="ml-1 text-xs text-muted-foreground">
                  {t('trips.startDate')}: {formatShortDate(trip.startDate)}
                </Text>
              </View>
            ) : null}

            {durationDays !== null && (
              <View className="flex-row items-center">
                <Icon name="clock-outline" size={13} color={colors.grey2} />
                <Text className="ml-1 text-xs text-muted-foreground">
                  {t('trips.days', { count: durationDays })}
                </Text>
              </View>
            )}
          </View>
        )}

        {enableTripStats && trip.excludedFromStats ? (
          <View
            className="mt-3 flex-row items-center"
            testID={testIds.tripStats.notInStatsLabel(trip.id)}
          >
            <Icon name="eye-off-outline" size={13} color={colors.grey2} />
            <Text className="ml-1 text-xs text-muted-foreground">
              {t('tripStats.log.notInStats')}
            </Text>
          </View>
        ) : null}

        {/* Alert */}
        <Alert title="" buttons={[]} ref={alertRef} />
      </View>
    </Pressable>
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
    <View className="mt-2 gap-2" testID={testIds.trips.upcomingStatus(trip.id)}>
      {timing ? (
        <View className="flex-row items-center">
          <Icon name="calendar-clock" size={14} color={colors.primary} />
          <Text className="ml-1 text-sm font-semibold text-primary">{timing}</Text>
        </View>
      ) : null}
      {showPacked ? (
        <View className="gap-1">
          <Text className="text-xs text-muted-foreground">
            {t('trips.packedCount', { packed: progress.packed, total: progress.total })}
          </Text>
          <View className="h-1 overflow-hidden rounded-full bg-primary/15">
            <View
              className="h-1 rounded-full bg-primary"
              style={{ width: `${Math.round((progress.packed / progress.total) * 100)}%` }}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

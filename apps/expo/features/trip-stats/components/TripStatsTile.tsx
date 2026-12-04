import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { useTripStatsRecord } from '../hooks/useTripStats';

/**
 * Home's Trip Stats row, with the count as its subtitle: this year's trips, or all-time trips before the year's first trip. Hidden until a trip has
 * finished, since there is nothing to show before then.
 */
export function TripStatsTile() {
  const { t } = useTranslation();
  const router = useRouter();
  const enableTripStats = useFeatureFlag('enableTripStats');
  const record = useTripStatsRecord();
  if (!enableTripStats || !record.hasTrips) return null;

  const useThisYear = record.thisYear.trips > 0;
  const totals = useThisYear ? record.thisYear : record.totals;
  const summary = t(useThisYear ? 'tripStats.tileThisYear' : 'tripStats.tileAllTime', {
    trips: t('tripStats.countTrips', { count: totals.trips }),
  });

  return (
    <HomeRow
      testID={testIds.tripStats.dashboardTile}
      title={t('tripStats.title')}
      subtitle={summary}
      icon="chart-bar"
      iconClassName="bg-green-600"
      onPress={() => router.push('/trip-stats')}
    />
  );
}

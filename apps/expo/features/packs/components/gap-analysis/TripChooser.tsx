import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { ListRow, SectionHeader } from 'expo-app/components/md3';
import type { Trip } from 'expo-app/features/trips/types';
import { formatDateRange } from 'expo-app/features/trips/utils/tripDateUtils';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { View } from 'react-native';

/**
 * First step of gap analysis from a pack: the user's upcoming trips as an MD3 list, soonest first,
 * where tapping one runs the check against it straight away. Entering the details by hand is the
 * secondary row below the list, for a trip that isn't planned yet.
 */
export function TripChooser({
  packName,
  trips,
  onPick,
  onEnterDetails,
}: {
  packName: string;
  trips: readonly Trip[];
  onPick: (trip: Trip) => void;
  onEnterDetails: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();

  return (
    <View className="pb-6">
      <View className="gap-1 px-4 pt-2">
        <Text variant="title3">{t('gapAnalysis.tripStepTitle')}</Text>
        <Text variant="body" className="text-muted-foreground">
          {t('gapAnalysis.tripStepBody', { pack: packName })}
        </Text>
      </View>

      <SectionHeader title={t('gapAnalysis.yourTrips')} />
      {trips.map((trip) => (
        <ListRow
          key={trip.id}
          icon="map-legend"
          title={trip.name}
          supporting={
            [trip.location?.name, formatDateRange({ start: trip.startDate, end: trip.endDate })]
              .filter(Boolean)
              .join(' · ') || null
          }
          trailing={<Icon name="chevron-right" size={24} color={colors.grey2} />}
          onPress={() => onPick(trip)}
          testID={testIds.gapAnalysis.tripOption(trip.id)}
        />
      ))}

      <View className="mt-4">
        <ListRow
          icon="pencil-outline"
          title={t('gapAnalysis.enterDetails')}
          supporting={t('gapAnalysis.enterDetailsBody')}
          trailing={<Icon name="chevron-right" size={24} color={colors.grey2} />}
          onPress={onEnterDetails}
          testID={testIds.gapAnalysis.enterDetails}
        />
      </View>
    </View>
  );
}

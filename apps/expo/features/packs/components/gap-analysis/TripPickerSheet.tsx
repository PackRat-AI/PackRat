import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { BottomSheetScrollView } from '@expo/ui/community/bottom-sheet';
import { Sheet } from '@packrat/ui/src/bottom-sheet';
import { Text } from '@packrat/ui/src/text';
import { ListRow } from 'expo-app/components/md3';
import type { Trip } from 'expo-app/features/trips/types';
import { formatDateRange } from 'expo-app/features/trips/utils/tripDateUtils';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { forwardRef } from 'react';
import { View } from 'react-native';

/** MD3 modal bottom sheet of the user's upcoming trips, soonest first; picking one fills the form. */
export const TripPickerSheet = forwardRef<
  BottomSheetModal,
  { trips: readonly Trip[]; onPick: (trip: Trip) => void }
>(function TripPickerSheet({ trips, onPick }, ref) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();

  return (
    <Sheet
      ref={ref}
      snapPoints={['50%', '90%']}
      index={0}
      backgroundStyle={{ backgroundColor: colors.card }}
    >
      <View className="gap-1 px-6 pb-2">
        <Text variant="title3">{t('gapAnalysis.chooseTrip')}</Text>
        <Text variant="subhead" className="text-muted-foreground">
          {t('gapAnalysis.tripSheetBody')}
        </Text>
      </View>
      <BottomSheetScrollView>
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
            onPress={() => onPick(trip)}
            testID={testIds.gapAnalysis.tripOption(trip.id)}
          />
        ))}
        <View className="h-8" />
      </BottomSheetScrollView>
    </Sheet>
  );
});

import { FilterChip, FlowRow, Text as JCText } from '@expo/ui/jetpack-compose';
import { testID as testIDModifier } from '@expo/ui/jetpack-compose/modifiers';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Text } from '@packrat/ui/src/text';
import { ThemedHost as Host } from '@packrat/ui/src/themed-host';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Pressable, View } from 'react-native';
import {
  GAP_ACTIVITIES,
  type GapActivity,
  TRIP_LENGTHS,
  type TripLength,
} from '../../utils/gapAnalysis';
import { ACTIVITY_LABEL_KEYS } from './labels';

function Heading({ title }: { title: string }) {
  const { colors } = useColorScheme();
  return (
    <Text variant="footnote" textColor={colors.grey3} className="px-1 font-medium">
      {title}
    </Text>
  );
}

/**
 * Step one of gap analysis, the trip-setup screen PackPoint and similar packing apps open with:
 * activity as MD3 filter chips (the same control the pack form uses), an optional place, and the
 * trip length as segmented buttons. Everything starts filled in, so the check is one tap away.
 */
export function TripDetailsForm({
  packName,
  activity,
  destination,
  tripLength,
  onActivityChange,
  onLocationPress,
  onLocationClear,
  onTripLengthChange,
}: {
  packName: string;
  activity: GapActivity;
  destination: string | null;
  tripLength: TripLength;
  onActivityChange: (activity: GapActivity) => void;
  onLocationPress: () => void;
  onLocationClear: () => void;
  onTripLengthChange: (tripLength: TripLength) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();

  return (
    <View className="gap-6 px-4 pb-6 pt-2">
      <Text variant="body" className="px-1 text-muted-foreground">
        {t('gapAnalysis.setupBody', { pack: packName })}
      </Text>

      <View className="gap-3">
        <Heading title={t('gapAnalysis.activity')} />
        <Host matchContents={{ vertical: true, horizontal: false }} style={{ width: '100%' }}>
          <FlowRow horizontalArrangement={{ spacedBy: 8 }} verticalArrangement={{ spacedBy: 8 }}>
            {GAP_ACTIVITIES.map((value) => (
              <FilterChip
                key={value}
                selected={activity === value}
                onClick={() => onActivityChange(value)}
                modifiers={[testIDModifier(testIds.gapAnalysis.activity(value))]}
              >
                <FilterChip.Label>
                  <JCText>{t(ACTIVITY_LABEL_KEYS[value])}</JCText>
                </FilterChip.Label>
              </FilterChip>
            ))}
          </FlowRow>
        </Host>
      </View>

      <View className="gap-3">
        <Heading title={t('gapAnalysis.location')} />
        <View
          className="min-h-14 flex-row items-center overflow-hidden rounded-xl border"
          style={{ borderColor: colors.grey3 }}
        >
          <Pressable
            onPress={onLocationPress}
            accessibilityRole="button"
            testID={testIds.gapAnalysis.locationField}
            android_ripple={{ color: colors.grey5 }}
            className="min-h-14 flex-1 flex-row items-center gap-3 pl-4 pr-2"
          >
            <Icon name="map-marker-outline" size={24} color={colors.grey2} />
            <Text
              variant="body"
              numberOfLines={1}
              className="flex-1"
              style={{ color: destination ? colors.foreground : colors.grey2 }}
            >
              {destination ?? t('gapAnalysis.addLocation')}
            </Text>
          </Pressable>
          {destination ? (
            <Pressable
              onPress={onLocationClear}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={t('gapAnalysis.removeLocation')}
              testID={testIds.gapAnalysis.removeLocation}
              android_ripple={{ color: colors.grey5, borderless: true, radius: 20 }}
              className="h-12 w-12 items-center justify-center"
            >
              <Icon name="close" size={24} color={colors.grey2} />
            </Pressable>
          ) : null}
        </View>
        <Text variant="footnote" className="px-1 text-muted-foreground">
          {t('gapAnalysis.locationHint')}
        </Text>
      </View>

      <View className="gap-3">
        <Heading title={t('gapAnalysis.tripLength')} />
        <SegmentedControl
          values={TRIP_LENGTHS.map((value) => t(`gapAnalysis.tripLengths.${value}`))}
          selectedIndex={TRIP_LENGTHS.indexOf(tripLength)}
          onIndexChange={(index) => {
            const next = TRIP_LENGTHS[index];
            if (next) onTripLengthChange(next);
          }}
          testID={testIds.gapAnalysis.tripLengthControl}
        />
      </View>
    </View>
  );
}

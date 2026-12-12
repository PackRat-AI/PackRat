import { FilterChip, FlowRow, Text as JCText } from '@expo/ui/jetpack-compose';
import { testID as testIDModifier } from '@expo/ui/jetpack-compose/modifiers';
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
 * Step one of gap analysis, the trip-setup screen PackPoint and similar packing apps open with: an
 * optional planned trip that fills in the rest, activity and trip length as MD3 filter chips (the
 * control the pack and trip forms use), and an optional place. Everything starts filled in, so the
 * check is one tap away.
 */
/** A field-like row: an icon, a value or placeholder, and an ✕ that clears it once set. */
function PickerField({
  icon,
  value,
  placeholder,
  onPress,
  onClear,
  clearLabel,
  testID,
  clearTestID,
}: {
  icon: string;
  value: string | null;
  placeholder: string;
  onPress: () => void;
  onClear: () => void;
  clearLabel: string;
  testID: string;
  clearTestID: string;
}) {
  const { colors } = useColorScheme();
  return (
    <View
      className="min-h-14 flex-row items-center overflow-hidden rounded-xl border"
      style={{ borderColor: colors.grey3 }}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        testID={testID}
        android_ripple={{ color: colors.grey5 }}
        className="min-h-14 flex-1 flex-row items-center gap-3 pl-4 pr-2"
      >
        <Icon name={icon} size={24} color={colors.grey2} />
        <Text
          variant="body"
          numberOfLines={1}
          className="flex-1"
          style={{ color: value ? colors.foreground : colors.grey2 }}
        >
          {value ?? placeholder}
        </Text>
      </Pressable>
      {value ? (
        <Pressable
          onPress={onClear}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          testID={clearTestID}
          android_ripple={{ color: colors.grey5, borderless: true, radius: 20 }}
          className="h-12 w-12 items-center justify-center"
        >
          <Icon name="close" size={24} color={colors.grey2} />
        </Pressable>
      ) : null}
    </View>
  );
}

function ChipGroup<T extends string>({
  options,
  value,
  label,
  onChange,
  testID,
}: {
  options: readonly T[];
  value: T;
  label: (option: T) => string;
  onChange: (option: T) => void;
  testID: (option: T) => string;
}) {
  return (
    <Host matchContents={{ vertical: true, horizontal: false }} style={{ width: '100%' }}>
      <FlowRow horizontalArrangement={{ spacedBy: 8 }} verticalArrangement={{ spacedBy: 8 }}>
        {options.map((option) => (
          <FilterChip
            key={option}
            selected={value === option}
            onClick={() => onChange(option)}
            modifiers={[testIDModifier(testID(option))]}
          >
            <FilterChip.Label>
              <JCText>{label(option)}</JCText>
            </FilterChip.Label>
          </FilterChip>
        ))}
      </FlowRow>
    </Host>
  );
}

export function TripDetailsForm({
  packName,
  tripName,
  canPickTrip,
  onTripPress,
  onTripClear,
  activity,
  destination,
  tripLength,
  onActivityChange,
  onLocationPress,
  onLocationClear,
  onTripLengthChange,
}: {
  packName: string;
  /** The planned trip the details came from, if the user picked one. */
  tripName: string | null;
  canPickTrip: boolean;
  onTripPress: () => void;
  onTripClear: () => void;
  activity: GapActivity;
  destination: string | null;
  tripLength: TripLength;
  onActivityChange: (activity: GapActivity) => void;
  onLocationPress: () => void;
  onLocationClear: () => void;
  onTripLengthChange: (tripLength: TripLength) => void;
}) {
  const { t } = useTranslation();

  return (
    <View className="gap-6 px-4 pb-6 pt-2">
      <Text variant="body" className="px-1 text-muted-foreground">
        {t('gapAnalysis.setupBody', { pack: packName })}
      </Text>

      {canPickTrip ? (
        <View className="gap-3">
          <Heading title={t('gapAnalysis.trip')} />
          <PickerField
            icon="map-legend"
            value={tripName}
            placeholder={t('gapAnalysis.chooseTrip')}
            onPress={onTripPress}
            onClear={onTripClear}
            clearLabel={t('gapAnalysis.clearTrip')}
            testID={testIds.gapAnalysis.tripField}
            clearTestID={testIds.gapAnalysis.clearTrip}
          />
          <Text variant="footnote" className="px-1 text-muted-foreground">
            {t('gapAnalysis.tripHint')}
          </Text>
        </View>
      ) : null}

      <View className="gap-3">
        <Heading title={t('gapAnalysis.activity')} />
        <ChipGroup
          options={GAP_ACTIVITIES}
          value={activity}
          label={(value) => t(ACTIVITY_LABEL_KEYS[value])}
          onChange={onActivityChange}
          testID={testIds.gapAnalysis.activity}
        />
      </View>

      <View className="gap-3">
        <Heading title={t('gapAnalysis.location')} />
        <PickerField
          icon="map-marker-outline"
          value={destination}
          placeholder={t('gapAnalysis.addLocation')}
          onPress={onLocationPress}
          onClear={onLocationClear}
          clearLabel={t('gapAnalysis.removeLocation')}
          testID={testIds.gapAnalysis.locationField}
          clearTestID={testIds.gapAnalysis.removeLocation}
        />
        <Text variant="footnote" className="px-1 text-muted-foreground">
          {t('gapAnalysis.locationHint')}
        </Text>
      </View>

      <View className="gap-3">
        <Heading title={t('gapAnalysis.tripLength')} />
        <ChipGroup
          options={TRIP_LENGTHS}
          value={tripLength}
          label={(value) => t(`gapAnalysis.tripLengths.${value}`)}
          onChange={onTripLengthChange}
          testID={testIds.gapAnalysis.tripLength}
        />
      </View>
    </View>
  );
}

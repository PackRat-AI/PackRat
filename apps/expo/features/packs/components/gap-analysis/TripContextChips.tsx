import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Pressable, ScrollView, View } from 'react-native';

/**
 * One trip-context chip, the MD3 filter chip with a trailing dropdown arrow that Google Maps and
 * Play use for a filter whose value is picked from a menu: 32dp tall, 8dp corners, outlined when
 * it holds its default and filled with secondaryContainer once the user has set it.
 */
function TripChip({
  icon,
  label,
  selected,
  onPress,
  onClear,
  clearLabel,
  disabled,
  testID,
  clearTestID,
  accessibilityLabel,
}: {
  icon: string;
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Shown as a trailing ✕ in place of the dropdown arrow, for a value that can be removed. */
  onClear?: () => void;
  clearLabel?: string;
  disabled: boolean;
  testID: string;
  clearTestID?: string;
  accessibilityLabel: string;
}) {
  const { colors } = useColorScheme();
  const fg = selected ? colors.secondaryForeground : colors.grey2;
  return (
    <View
      className="h-8 flex-row items-center overflow-hidden rounded-lg"
      style={{
        backgroundColor: selected ? colors.secondary : 'transparent',
        borderWidth: selected ? 0 : 1,
        borderColor: colors.grey4,
        opacity: disabled ? 0.38 : 1,
      }}
    >
      <Pressable
        onPress={onPress}
        disabled={disabled}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        android_ripple={{ color: colors.grey5 }}
        className="h-8 flex-row items-center gap-2 pl-2"
        style={{ paddingRight: onClear ? 4 : 8 }}
      >
        <Icon name={icon} size={18} color={selected ? fg : colors.primary} />
        <Text
          variant="subhead"
          className="font-medium"
          numberOfLines={1}
          style={{ color: selected ? fg : colors.foreground, maxWidth: 180 }}
        >
          {label}
        </Text>
        {onClear ? null : <Icon name="menu-down" size={18} color={fg} />}
      </Pressable>
      {onClear ? (
        <Pressable
          onPress={onClear}
          disabled={disabled}
          hitSlop={8}
          testID={clearTestID}
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          android_ripple={{ color: colors.grey5, borderless: true, radius: 14 }}
          className="h-8 justify-center pl-1 pr-2"
        >
          <Icon name="close" size={18} color={fg} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The trip the pack is checked against, as a scrolling row of chips under the top app bar. */
export function TripContextChips({
  activityLabel,
  activityIsDefault,
  location,
  tripLengthLabel,
  tripLengthIsDefault,
  disabled,
  onActivityPress,
  onLocationPress,
  onLocationClear,
  onTripLengthPress,
}: {
  activityLabel: string;
  activityIsDefault: boolean;
  location: string | null;
  tripLengthLabel: string;
  tripLengthIsDefault: boolean;
  disabled: boolean;
  onActivityPress: () => void;
  onLocationPress: () => void;
  onLocationClear: () => void;
  onTripLengthPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-2 px-4 py-2"
      keyboardShouldPersistTaps="handled"
    >
      <TripChip
        icon="hiking"
        label={activityLabel}
        selected={!activityIsDefault}
        onPress={onActivityPress}
        disabled={disabled}
        testID={testIds.gapAnalysis.activityChip}
        accessibilityLabel={`${t('gapAnalysis.activity')}: ${activityLabel}`}
      />
      <TripChip
        icon={location ? 'map-marker' : 'map-marker-plus-outline'}
        label={location ?? t('gapAnalysis.addLocation')}
        selected={Boolean(location)}
        onPress={onLocationPress}
        onClear={location ? onLocationClear : undefined}
        clearLabel={t('gapAnalysis.removeLocation')}
        disabled={disabled}
        testID={testIds.gapAnalysis.locationChip}
        clearTestID={testIds.gapAnalysis.removeLocation}
        accessibilityLabel={
          location ? `${t('gapAnalysis.location')}: ${location}` : t('gapAnalysis.addLocation')
        }
      />
      <TripChip
        icon="calendar-range"
        label={tripLengthLabel}
        selected={!tripLengthIsDefault}
        onPress={onTripLengthPress}
        disabled={disabled}
        testID={testIds.gapAnalysis.tripLengthChip}
        accessibilityLabel={`${t('gapAnalysis.tripLength')}: ${tripLengthLabel}`}
      />
    </ScrollView>
  );
}

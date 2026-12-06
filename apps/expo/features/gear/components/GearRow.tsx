import type { GearItem } from '@packrat/schemas/gear';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { useFormatGrams } from '../lib/format';
import { gearRowGrams } from '../utils/gearInventory';
import { GearImage } from './GearImage';

/**
 * A Material 3 three-line list item for one piece of gear: photo, name, brand and weight, and
 * quantity and pack count. Selected rows take the secondary-container tint with a check over the
 * photo, as in Google Files and Photos.
 */
export const GearRow = memo(function GearRow({
  item,
  selected = false,
  disabled = false,
  trailing,
  onPress,
  onLongPress,
  testID,
}: {
  item: GearItem;
  selected?: boolean;
  disabled?: boolean;
  trailing?: React.ReactNode;
  onPress: (item: GearItem) => void;
  onLongPress?: (item: GearItem) => void;
  testID: string;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();

  const line2 = [item.brand, formatGrams(gearRowGrams(item))].filter(Boolean).join(' · ');
  const line3 = [
    item.quantity > 1 ? t('gear.quantity', { count: item.quantity }) : null,
    item.packIds.length > 0 ? t('gear.inPacks', { count: item.packIds.length }) : null,
    item.status === 'retired' ? t('gear.retiredBadge') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={onLongPress ? () => onLongPress(item) : undefined}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      android_ripple={{ color: colors.grey5 }}
      className="min-h-[72px] flex-row items-center gap-4 px-4 py-2"
      style={[
        selected ? { backgroundColor: colors.secondary } : null,
        disabled ? { opacity: 0.5 } : null,
      ]}
    >
      <View className="h-14 w-14">
        <GearImage image={item.image} userId={item.userId} className="h-14 w-14 rounded-lg" />
        {selected ? (
          <View
            className="absolute inset-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: colors.primary }}
          >
            <Icon name="check" size={28} color={colors.primaryForeground} />
          </View>
        ) : null}
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="body" numberOfLines={1}>
          {item.name}
        </Text>
        <Text
          variant="subhead"
          className="text-muted-foreground"
          style={selected ? { color: colors.secondaryForeground } : undefined}
          numberOfLines={1}
        >
          {line2}
        </Text>
        {line3 ? (
          <Text
            variant="footnote"
            className="text-muted-foreground"
            style={selected ? { color: colors.secondaryForeground } : undefined}
            numberOfLines={1}
          >
            {line3}
          </Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  );
});

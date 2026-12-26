import type { ShoppingListItem } from '@packrat/schemas/shoppingList';
import { Text } from '@packrat/ui/src/text';
import { normalize } from '@packrat/units';
import { Icon } from 'expo-app/components/Icon';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import { formatPrice, useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { rowCost } from '../utils/shoppingList';

/**
 * One shopping-list row: a checkbox to mark it bought, the photo, name, weight and quantity, and
 * the estimated cost. Bought rows are struck through.
 */
export const ShoppingRow = memo(function ShoppingRow({
  item,
  onToggle,
  onPress,
  testID,
  checkboxTestID,
}: {
  item: ShoppingListItem;
  onToggle: (item: ShoppingListItem) => void;
  onPress: (item: ShoppingListItem) => void;
  testID: string;
  checkboxTestID: string;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();
  const purchased = !!item.purchasedAt;
  const cost = rowCost(item);

  const meta = [
    item.brand,
    item.weight != null && item.weightUnit
      ? formatGrams(normalize({ weight: item.weight, unit: item.weightUnit }))
      : null,
    item.quantity > 1 ? t('shoppingList.quantity', { count: item.quantity }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      onPress={() => onPress(item)}
      testID={testID}
      accessibilityRole="button"
      android_ripple={{ color: colors.grey5 }}
      className="min-h-[72px] flex-row items-center gap-3 py-2 pl-1 pr-4"
    >
      <Pressable
        onPress={() => onToggle(item)}
        hitSlop={4}
        className="h-12 w-12 items-center justify-center"
        accessibilityRole="checkbox"
        accessibilityState={{ checked: purchased }}
        accessibilityLabel={t(
          purchased ? 'shoppingList.markNotPurchased' : 'shoppingList.markPurchased',
          { name: item.name },
        )}
        android_ripple={{ borderless: true, color: colors.grey5 }}
        testID={checkboxTestID}
      >
        <Icon
          name={purchased ? 'checkbox-marked' : 'checkbox-blank-outline'}
          size={24}
          color={purchased ? colors.primary : colors.grey}
        />
      </Pressable>
      <CatalogItemImage
        imageUrl={item.image}
        resizeMode="cover"
        className="h-12 w-12 rounded-lg"
        style={purchased ? { opacity: 0.6 } : undefined}
      />
      <View className="flex-1 gap-0.5">
        <Text
          variant="body"
          numberOfLines={1}
          className={purchased ? 'text-muted-foreground line-through' : undefined}
        >
          {item.name}
        </Text>
        {meta ? (
          <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {cost != null ? (
        <Text
          variant="subhead"
          className={purchased ? 'text-muted-foreground' : 'font-medium'}
          style={{ fontVariant: ['tabular-nums'] }}
        >
          {formatPrice({ value: cost })}
        </Text>
      ) : null}
    </Pressable>
  );
});

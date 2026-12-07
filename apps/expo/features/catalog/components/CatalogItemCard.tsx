import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { ListCard } from 'expo-app/components/md3';
import { formatPrice, useFormatGrams } from 'expo-app/features/gear/lib/format';
import { convertToGrams } from 'expo-app/features/packs/utils/convertToGrams';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { testIds } from 'expo-app/lib/testIds';
import { View } from 'react-native';
import type { CatalogItem } from '../types';
import { CatalogItemImage } from './CatalogItemImage';

type CatalogItemCardProps = {
  item: CatalogItem;
  onPress: () => void;
};

/**
 * A catalog product as a shopping row, the shape Google Shopping and REI use: a square product
 * photo, then brand, name, rating with review count, and weight and price on the last line.
 */
export function CatalogItemCard({ item, onPress }: CatalogItemCardProps) {
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();

  const weight =
    item.weight != null
      ? formatGrams(convertToGrams({ weight: item.weight, unit: item.weightUnit ?? 'g' }))
      : null;
  const price =
    item.price != null ? formatPrice({ value: item.price, currencyCode: item.currency }) : null;

  return (
    <ListCard onPress={onPress} testID={testIds.catalog.item(item.name)}>
      <View className="flex-row gap-4">
        <View className="overflow-hidden rounded-xl bg-white" style={{ width: 88, height: 88 }}>
          <CatalogItemImage
            imageUrl={item.images?.[0]}
            resizeMode="contain"
            style={{ width: 88, height: 88 }}
          />
        </View>
        <View className="flex-1 gap-0.5">
          {item.brand ? (
            <Text variant="caption1" className="text-muted-foreground" numberOfLines={1}>
              {item.brand}
            </Text>
          ) : null}
          <Text variant="body" className="font-medium" numberOfLines={2}>
            {item.name}
          </Text>
          {item.ratingValue ? (
            <View className="flex-row items-center gap-1">
              <Icon name="star" size={14} color={colors.yellow} />
              <Text variant="footnote" className="text-muted-foreground">
                {item.ratingValue.toFixed(1)}
                {item.reviewCount ? ` (${item.reviewCount})` : ''}
              </Text>
            </View>
          ) : null}
          <View className="mt-auto flex-row items-center justify-between pt-1">
            <Text variant="footnote" className="text-muted-foreground">
              {weight ?? ''}
            </Text>
            {price ? (
              <Text variant="callout" className="font-semibold">
                {price}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
    </ListCard>
  );
}

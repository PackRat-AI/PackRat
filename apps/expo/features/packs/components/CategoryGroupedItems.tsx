import { Text } from '@packrat/ui/src/text';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { type AnalysisItem, computeWeightAnalysis } from '../utils/weightAnalysis';

/**
 * Items grouped by category, heaviest group first, each headed by its name, count and subtotal —
 * how LighterPack and PackLight lay out a gear list.
 */
export function CategoryGroupedItems<T extends AnalysisItem & { id: string }>({
  items,
  renderItem,
}: {
  items: readonly T[];
  renderItem: (item: T) => ReactNode;
}) {
  const { t } = useTranslation();
  const formatGrams = useFormatGrams();
  const groups = computeWeightAnalysis({ items, includeWornAndConsumable: true }).categories;

  return (
    <View>
      {groups.map((group) => (
        <View key={group.name}>
          <View className="flex-row items-baseline justify-between px-4 pt-4 pb-2">
            <Text variant="subhead" className="font-medium">
              {group.name}
            </Text>
            <Text variant="footnote" className="text-muted-foreground">
              {t('packs.groupSummary', {
                count: group.items.length,
                weight: formatGrams(group.grams),
              })}
            </Text>
          </View>
          <View className="px-4">{group.items.map(({ item }) => renderItem(item))}</View>
        </View>
      ))}
    </View>
  );
}

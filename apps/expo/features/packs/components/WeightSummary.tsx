import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { StatGrid, useCategoryPalette, WeightSplitBar } from 'expo-app/components/md3';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { Pressable, View } from 'react-native';
import { formatShare, type WeightAnalysis } from '../utils/weightAnalysis';

/**
 * The headline weights (base, worn, consumable, total) and a category split bar with a legend,
 * the way Health and Fit lead a detail page with its summary numbers. Tapping the bar opens the
 * full breakdown when `onOpenBreakdown` is given.
 */
export function WeightSummary({
  analysis,
  onOpenBreakdown,
  breakdownTestID,
}: {
  analysis: WeightAnalysis;
  onOpenBreakdown?: () => void;
  breakdownTestID?: string;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const palette = useCategoryPalette();
  const formatGrams = useFormatGrams();

  return (
    <View className="gap-2">
      <StatGrid
        stats={[
          { key: 'base', label: t('packs.base'), value: formatGrams(analysis.baseGrams) },
          analysis.wornGrams > 0 && {
            key: 'worn',
            label: t('packs.filterWorn'),
            value: formatGrams(analysis.wornGrams),
          },
          analysis.consumableGrams > 0 && {
            key: 'consumable',
            label: t('packs.filterConsumable'),
            value: formatGrams(analysis.consumableGrams),
          },
          { key: 'total', label: t('packs.total'), value: formatGrams(analysis.totalGrams) },
        ]}
      />
      {analysis.slices.length > 0 ? (
        <Pressable
          onPress={onOpenBreakdown}
          disabled={!onOpenBreakdown}
          android_ripple={{ color: colors.grey5 }}
          className="mx-4 gap-3 overflow-hidden rounded-xl px-4 py-3"
          style={{ backgroundColor: colors.card }}
          accessibilityRole={onOpenBreakdown ? 'button' : undefined}
          testID={breakdownTestID}
        >
          <WeightSplitBar
            height={8}
            segments={analysis.slices.map((slice) => ({ key: slice.name, grams: slice.grams }))}
          />
          <View className="flex-row flex-wrap gap-x-4 gap-y-1">
            {analysis.slices.map((slice, index) => (
              <View key={slice.name} className="flex-row items-center gap-1.5">
                <View
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: palette[Math.min(index, palette.length - 1)] }}
                />
                <Text variant="caption1" className="text-muted-foreground">
                  {slice.name} {formatShare(slice.share)}
                </Text>
              </View>
            ))}
          </View>
          {onOpenBreakdown ? (
            <View className="flex-row items-center justify-between">
              <Text variant="subhead" className="font-medium text-primary">
                {t('weightAnalysis.seeBreakdown')}
              </Text>
              <Icon name="chevron-right" size={20} color={colors.primary} />
            </View>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
}

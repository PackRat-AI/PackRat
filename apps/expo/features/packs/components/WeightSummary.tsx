import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useCategoryPalette, WeightSplitBar } from 'expo-app/components/md3';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { Pressable, View } from 'react-native';
import { formatShare, type WeightAnalysis } from '../utils/weightAnalysis';

// One colour per weight, as on iOS: total blue, base green, worn orange, consumable purple.
const WEIGHT_TINTS = Object.freeze({
  light: {
    total: { text: 'rgb(0, 88, 186)', fill: 'rgba(0, 88, 186, 0.12)' },
    base: { text: 'rgb(27, 120, 50)', fill: 'rgba(27, 120, 50, 0.12)' },
    worn: { text: 'rgb(180, 80, 0)', fill: 'rgba(230, 110, 0, 0.14)' },
    consumable: { text: 'rgb(120, 60, 170)', fill: 'rgba(120, 60, 170, 0.12)' },
  },
  dark: {
    total: { text: 'rgb(170, 199, 255)', fill: 'rgba(120, 170, 255, 0.18)' },
    base: { text: 'rgb(140, 220, 150)', fill: 'rgba(110, 200, 120, 0.18)' },
    worn: { text: 'rgb(255, 184, 120)', fill: 'rgba(255, 160, 80, 0.18)' },
    consumable: { text: 'rgb(214, 180, 250)', fill: 'rgba(190, 150, 240, 0.18)' },
  },
} as const);

/**
 * The headline weights (total, base, worn, consumable) as four tinted tiles like iOS, and a category split bar with a legend,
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
  const { colors, isDarkColorScheme } = useColorScheme();
  const palette = useCategoryPalette();
  const formatGrams = useFormatGrams();

  return (
    <View className="gap-2">
      <View className="mx-4 flex-row flex-wrap gap-2.5">
        {[
          { key: 'total', label: t('packs.total'), grams: analysis.totalGrams },
          { key: 'base', label: t('packs.base'), grams: analysis.baseGrams },
          { key: 'worn', label: t('packs.filterWorn'), grams: analysis.wornGrams },
          {
            key: 'consumable',
            label: t('packs.filterConsumable'),
            grams: analysis.consumableGrams,
          },
        ].map((stat) => {
          const tint = (isDarkColorScheme ? WEIGHT_TINTS.dark : WEIGHT_TINTS.light)[
            stat.key as keyof typeof WEIGHT_TINTS.light
          ];
          return (
            <View
              key={stat.key}
              className="gap-0.5 rounded-xl p-3"
              style={{ backgroundColor: tint.fill, flexBasis: '47%', flexGrow: 1 }}
              accessible
            >
              <Text variant="caption1" className="text-muted-foreground">
                {stat.label}
              </Text>
              <Text variant="callout" className="font-bold" style={{ color: tint.text }}>
                {formatGrams(stat.grams)}
              </Text>
            </View>
          );
        })}
      </View>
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

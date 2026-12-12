import { Checkbox } from '@packrat/ui/src/checkbox';
import { Text } from '@packrat/ui/src/text';
import { LeadingTile, ListCard, TonalChip } from 'expo-app/components/md3';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import type { CatalogItem } from 'expo-app/features/catalog/types';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { convertToGrams } from 'expo-app/features/packs/utils/convertToGrams';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { View } from 'react-native';
import type { GapAnalysisItem } from '../../hooks/usePackGapAnalysis';

/** Brand and weight of a catalog product, e.g. "Petzl · 75 g". */
export function useMatchDetails() {
  const formatGrams = useFormatGrams();
  return (item: CatalogItem) =>
    [
      item.brand,
      item.weight != null
        ? formatGrams(convertToGrams({ weight: item.weight, unit: item.weightUnit ?? 'g' }))
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
}

export function MatchTile({ item, size = 56 }: { item: CatalogItem | undefined; size?: number }) {
  const image = item?.images?.[0];
  return (
    <LeadingTile
      icon="bag-personal-outline"
      size={size}
      renderImage={
        image
          ? (style) => <CatalogItemImage imageUrl={image} style={style} resizeMode="cover" />
          : undefined
      }
    />
  );
}

/**
 * One missing-gear suggestion: the catalog product that fills it, why it matters, and a checkbox.
 * Tapping the card opens the other matches; a suggestion with no match explains the gap only.
 */
export function GapRow({
  index,
  gap,
  match,
  isLoadingMatch,
  selected,
  onToggle,
  onPress,
}: {
  index: number;
  gap: GapAnalysisItem;
  match: CatalogItem | undefined;
  isLoadingMatch: boolean;
  selected: boolean;
  onToggle: () => void;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const details = useMatchDetails();
  const hasMatch = Boolean(match);

  return (
    <ListCard
      onPress={hasMatch ? onPress : undefined}
      selected={selected}
      testID={testIds.gapAnalysis.row(index)}
    >
      <View className="flex-row gap-4">
        <MatchTile item={match} />
        <View className="flex-1 gap-0.5">
          <Text variant="caption1" className="font-medium" style={{ color: colors.primary }}>
            {gap.suggestion}
          </Text>
          {match ? (
            <>
              <Text variant="body" className="font-medium" numberOfLines={2}>
                {match.name}
              </Text>
              {details(match) ? (
                <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
                  {details(match)}
                </Text>
              ) : null}
            </>
          ) : (
            <Text variant="subhead" className="text-muted-foreground">
              {isLoadingMatch ? t('gapAnalysis.findingMatch') : t('gapAnalysis.noMatch')}
            </Text>
          )}
          <Text variant="footnote" className="mt-1 text-muted-foreground" numberOfLines={3}>
            {gap.reason}
          </Text>
          {gap.worn || gap.consumable ? (
            <View className="mt-2 flex-row gap-2">
              {gap.worn ? (
                <TonalChip label={t('gapAnalysis.worn')} icon="tshirt-crew-outline" />
              ) : null}
              {gap.consumable ? (
                <TonalChip label={t('gapAnalysis.consumable')} icon="food-apple-outline" />
              ) : null}
            </View>
          ) : null}
        </View>
        {hasMatch ? (
          <View className="justify-center">
            <Checkbox
              checked={selected}
              onCheckedChange={onToggle}
              testID={testIds.gapAnalysis.rowCheckbox(index)}
            />
          </View>
        ) : null}
      </View>
    </ListCard>
  );
}

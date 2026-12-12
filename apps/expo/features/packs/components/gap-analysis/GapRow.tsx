import { Button } from '@packrat/ui/src/button';
import { Checkbox } from '@packrat/ui/src/checkbox';
import { Text } from '@packrat/ui/src/text';
import { LeadingTile, TonalChip } from 'expo-app/components/md3';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import type { CatalogItem } from 'expo-app/features/catalog/types';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { convertToGrams } from 'expo-app/features/packs/utils/convertToGrams';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Pressable, View } from 'react-native';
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
 * One missing-gear suggestion as an MD3 list item whose primary action is its checkbox: tapping
 * anywhere on the row ticks it, as in Google Play's update list or Files' selection. Picking a
 * different product is a separate, labelled text button, and a ticked row keeps its surface; only
 * the checkbox shows the state.
 */
export function GapRow({
  index,
  gap,
  match,
  isLoadingMatch,
  hasAlternatives,
  selected,
  onToggle,
  onChooseAnother,
}: {
  index: number;
  gap: GapAnalysisItem;
  match: CatalogItem | undefined;
  isLoadingMatch: boolean;
  hasAlternatives: boolean;
  selected: boolean;
  onToggle: () => void;
  onChooseAnother: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const details = useMatchDetails();
  const line = match ? details(match) : '';

  const content = (
    <View className="flex-row gap-4 px-4 py-3">
      <MatchTile item={match} />
      <View className="flex-1 gap-0.5">
        <Text variant="caption1" className="font-medium" style={{ color: colors.primary }}>
          {gap.suggestion}
        </Text>
        {match ? (
          <>
            <Text variant="body" numberOfLines={2}>
              {match.name}
            </Text>
            {line ? (
              <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
                {line}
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
        {match && hasAlternatives ? (
          <View className="-ml-3 mt-1 flex-row">
            <Button
              variant="text"
              onPress={onChooseAnother}
              testID={testIds.gapAnalysis.chooseAnother(index)}
            >
              <Text>{t('gapAnalysis.chooseAnother')}</Text>
            </Button>
          </View>
        ) : null}
      </View>
      {match ? (
        <View className="pt-4">
          <Checkbox
            checked={selected}
            onCheckedChange={onToggle}
            testID={testIds.gapAnalysis.rowCheckbox(index)}
          />
        </View>
      ) : null}
    </View>
  );

  if (!match) return <View testID={testIds.gapAnalysis.row(index)}>{content}</View>;

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      android_ripple={{ color: colors.grey5 }}
      testID={testIds.gapAnalysis.row(index)}
    >
      {content}
    </Pressable>
  );
}

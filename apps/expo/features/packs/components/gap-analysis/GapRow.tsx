import { Button } from '@packrat/ui/src/button';
import { Checkbox } from '@packrat/ui/src/checkbox';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { LeadingTile } from 'expo-app/components/md3';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import type { CatalogItem } from 'expo-app/features/catalog/types';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { convertToGrams } from 'expo-app/features/packs/utils/convertToGrams';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useState } from 'react';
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

/**
 * The product photo, or the gear icon tile when there is none or it fails to load, so a swapped-in
 * product without a usable photo keeps the same rounded tile.
 */
export function MatchTile({ item, size = 56 }: { item: CatalogItem | undefined; size?: number }) {
  const image = item?.images?.find(Boolean);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const showImage = Boolean(image) && image !== failedImage;
  return (
    <LeadingTile
      icon="bag-personal-outline"
      size={size}
      renderImage={
        showImage && image
          ? (style) => (
              <CatalogItemImage
                imageUrl={image}
                style={style}
                resizeMode="cover"
                onError={() => setFailedImage(image)}
              />
            )
          : undefined
      }
    />
  );
}

/**
 * One missing-gear suggestion as an MD3 list item whose primary action is its checkbox: tapping
 * anywhere on the row ticks it. Why it matters sits behind an info button and swapping in a different
 * product is a labelled text button, both separate targets; a ticked row keeps its surface and
 * only the checkbox shows the state.
 */
export function GapRow({
  index,
  gap,
  match,
  isLoadingMatch,
  hasAlternatives,
  selected,
  onToggle,
  onSwap,
  onInfo,
}: {
  index: number;
  gap: GapAnalysisItem;
  match: CatalogItem | undefined;
  isLoadingMatch: boolean;
  hasAlternatives: boolean;
  selected: boolean;
  onToggle: () => void;
  onSwap: () => void;
  onInfo: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const details = useMatchDetails();
  const line = match ? details(match) : '';

  const content = (
    <View className="flex-row gap-4 px-4 py-3">
      <MatchTile item={match} />
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-1">
          <Text
            variant="caption1"
            className="shrink font-medium"
            numberOfLines={1}
            style={{ color: colors.primary }}
          >
            {gap.suggestion}
          </Text>
          <Pressable
            onPress={onInfo}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('gapAnalysis.whyItMattersFor', { name: gap.suggestion })}
            testID={testIds.gapAnalysis.info(index)}
            android_ripple={{ color: colors.grey5, borderless: true, radius: 16 }}
            className="h-6 w-6 items-center justify-center"
          >
            <Icon name="information-outline" size={18} color={colors.grey2} />
          </Pressable>
        </View>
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
        {match && hasAlternatives ? (
          <View className="-ml-3 mt-1 flex-row">
            <Button variant="text" onPress={onSwap} testID={testIds.gapAnalysis.swap(index)}>
              <Text>{t('gapAnalysis.swap')}</Text>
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

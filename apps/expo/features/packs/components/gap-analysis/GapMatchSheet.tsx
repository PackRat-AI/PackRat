import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { BottomSheetScrollView } from '@expo/ui/community/bottom-sheet';
import { Sheet } from '@packrat/ui/src/bottom-sheet';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import type { CatalogItem } from 'expo-app/features/catalog/types';
import { formatPrice } from 'expo-app/features/gear/lib/format';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { forwardRef } from 'react';
import { Pressable, View } from 'react-native';
import { MatchTile, useMatchDetails } from './GapRow';

/**
 * MD3 modal bottom sheet listing the catalog products that could fill one gap, best match first,
 * as a single-choice list: the chosen one carries a filled radio. Picking a row chooses it.
 */
export const GapMatchSheet = forwardRef<
  BottomSheetModal,
  {
    suggestion: string;
    matches: readonly CatalogItem[];
    chosenId: number | undefined;
    onChoose: (item: CatalogItem) => void;
  }
>(function GapMatchSheet({ suggestion, matches, chosenId, onChoose }, ref) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const details = useMatchDetails();

  return (
    <Sheet
      ref={ref}
      snapPoints={['60%', '90%']}
      index={0}
      backgroundStyle={{ backgroundColor: colors.card }}
    >
      <View className="gap-1 px-6 pb-4">
        <Text variant="title3">{suggestion}</Text>
        <Text variant="subhead" className="text-muted-foreground">
          {t('gapAnalysis.matchSheetBody')}
        </Text>
      </View>
      <BottomSheetScrollView>
        {matches.map((item) => {
          const chosen = item.id === chosenId;
          const line = [
            details(item),
            item.price != null
              ? formatPrice({ value: item.price, currencyCode: item.currency })
              : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <Pressable
              key={item.id}
              onPress={() => onChoose(item)}
              accessibilityRole="radio"
              accessibilityState={{ checked: chosen }}
              android_ripple={{ color: colors.grey5 }}
              testID={testIds.gapAnalysis.match(item.id)}
              className="min-h-[72px] flex-row items-center gap-4 px-4 py-2"
            >
              <MatchTile item={item} size={48} />
              <View className="flex-1">
                <Text variant="body" numberOfLines={2}>
                  {item.name}
                </Text>
                {line ? (
                  <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
                    {line}
                  </Text>
                ) : null}
              </View>
              <Icon
                name={chosen ? 'radiobox-marked' : 'radiobox-blank'}
                size={24}
                color={chosen ? colors.primary : colors.grey2}
              />
            </Pressable>
          );
        })}
        <View className="h-8" />
      </BottomSheetScrollView>
    </Sheet>
  );
});

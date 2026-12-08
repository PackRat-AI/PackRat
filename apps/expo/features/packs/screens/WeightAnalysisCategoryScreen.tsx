import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePackOwnershipCheck } from '../hooks/usePackOwnershipCheck';
import { useWeightAnalysisPack } from '../hooks/useWeightAnalysisPack';
import {
  computeWeightAnalysis,
  formatAnalysisWeight,
  formatShare,
  UNCATEGORIZED,
} from '../utils/weightAnalysis';

/** One category's items, heaviest first, with each item's share of the category. */
export function WeightAnalysisCategoryScreen() {
  const params = useLocalSearchParams<{ id: string; name: string }>();
  const id = String(params.id);
  const name = String(params.name);
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const router = useRouter();
  const { colors } = useColorScheme();
  const { unit } = useWeightUnit();
  const isOwnedByUser = usePackOwnershipCheck(id);
  const { items } = useWeightAnalysisPack(id);

  // Everything carried, so an item stays listed whatever the toggle on the previous screen says.
  const category = useMemo(
    () =>
      computeWeightAnalysis({ items: items, includeWornAndConsumable: true }).categories.find(
        (entry) => entry.name === name,
      ),
    [items, name],
  );
  const title = name === UNCATEGORIZED ? t('weightAnalysis.uncategorized') : name;
  const weight = (grams: number) => formatAnalysisWeight({ grams, unit });

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <Stack.Screen options={{ ...getAppBarOptions(), title }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-4 px-4 pb-10 pt-4"
        testID={testIds.weightAnalysis.categoryScreen}
        {...appBarScroll}
      >
        {Platform.OS === 'android' ? (
          <View className="-mx-4 -mt-4">
            <TopAppBarLargeTitle title={title} />
          </View>
        ) : null}
        {category ? (
          <>
            <View className="px-1">
              <Text variant="title1" className="font-bold">
                {weight(category.grams)}
              </Text>
              <Text className="text-muted-foreground">
                {t('packs.itemsCount', { count: category.items.length })}
              </Text>
            </View>
            <View className="overflow-hidden rounded-xl border border-border bg-card">
              {category.items.map((entry, index) => (
                <Pressable
                  key={entry.item.id}
                  onPress={
                    isOwnedByUser
                      ? () => router.push({ pathname: '/item/[id]', params: { id: entry.item.id } })
                      : undefined
                  }
                  android_ripple={isOwnedByUser ? { color: colors.grey5 } : undefined}
                  className={`px-4 py-3 ${index > 0 ? 'border-t border-border' : ''}`}
                >
                  <View className="flex-row items-center gap-3">
                    <View className="flex-1">
                      <Text numberOfLines={1}>{entry.item.name}</Text>
                      <Text variant="footnote" className="text-muted-foreground">
                        {[
                          entry.item.quantity > 1 ? `× ${entry.item.quantity}` : null,
                          entry.item.worn ? t('weightAnalysis.worn') : null,
                          !entry.item.worn && entry.item.consumable
                            ? t('weightAnalysis.consumable')
                            : null,
                          formatShare(entry.shareOfCategory),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <Text className="font-medium">{weight(entry.grams)}</Text>
                    {isOwnedByUser ? (
                      <Icon name="chevron-right" size={17} color={colors.grey} />
                    ) : null}
                  </View>
                  <View className="mt-2 h-1 overflow-hidden rounded-full bg-primary/15">
                    <View
                      className="h-1 rounded-full bg-primary"
                      style={{ width: `${Math.round(entry.shareOfCategory * 100)}%` }}
                    />
                  </View>
                </Pressable>
              ))}
            </View>
          </>
        ) : (
          <Text className="p-4 text-center text-muted-foreground">
            {t('weightAnalysis.categoryEmpty')}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

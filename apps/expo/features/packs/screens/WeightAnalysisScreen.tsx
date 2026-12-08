import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { Toggle } from '@packrat/ui/src/toggle';
import { Icon } from 'expo-app/components/Icon';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { categoryColor } from '../components/weight-analysis/palette';
import { usePackOwnershipCheck } from '../hooks/usePackOwnershipCheck';
import { useWeightAnalysisPack } from '../hooks/useWeightAnalysisPack';
import {
  type BaseWeightClass,
  computeWeightAnalysis,
  formatAnalysisWeight,
  formatShare,
  OTHER_SLICE,
} from '../utils/weightAnalysis';

const CLASS_LABEL_KEYS = Object.freeze({
  superUltralight: 'weightAnalysis.class.superUltralight',
  ultralight: 'weightAnalysis.class.ultralight',
  lightweight: 'weightAnalysis.class.lightweight',
  traditional: 'weightAnalysis.class.traditional',
} as const satisfies Record<BaseWeightClass, string>);

export function WeightAnalysisScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = String(rawId);
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const router = useRouter();
  const { colors } = useColorScheme();
  const { unit } = useWeightUnit();
  const classAlertRef = useRef<AlertMethods>(null);
  const isOwnedByUser = usePackOwnershipCheck(id);
  const { hasPack, items, isLoading, isError, refetch } = useWeightAnalysisPack(id);
  const [includeWornAndConsumable, setIncludeWornAndConsumable] = useState(false);

  const analysis = useMemo(
    () => computeWeightAnalysis({ items, includeWornAndConsumable }),
    [items, includeWornAndConsumable],
  );
  const colorFor = useMemo(() => {
    const named = new Map(
      analysis.slices
        .filter((slice) => !slice.isOther)
        .map((slice, index) => [slice.name, categoryColor({ index, isOther: false })]),
    );
    return (name: string) => named.get(name) ?? categoryColor({ index: 0, isOther: true });
  }, [analysis.slices]);

  const weight = (grams: number) => formatAnalysisWeight({ grams, unit });
  const openCategory = (name: string) =>
    router.push({ pathname: '/weight-analysis/[id]/category', params: { id, name } });
  const openItem = (itemId: string) =>
    router.push({ pathname: '/item/[id]', params: { id: itemId } });

  const showClassInfo = () =>
    classAlertRef.current?.alert({
      title: t('weightAnalysis.classInfoTitle'),
      message: t(unit === 'kg' ? 'weightAnalysis.classInfoKg' : 'weightAnalysis.classInfoLb'),
      materialIcon: { name: 'information-outline' },
      buttons: [{ text: t('packs.gotIt'), style: 'default' }],
    });

  const header = (
    <Stack.Screen options={{ ...getAppBarOptions(), title: t('weightAnalysis.title') }} />
  );
  const largeTitle = <TopAppBarLargeTitle title={t('weightAnalysis.title')} />;

  if (!hasPack && isLoading) {
    return (
      <View className="flex-1">
        {header}
        {largeTitle}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      </View>
    );
  }

  if (!hasPack || isError) {
    return (
      <View className="flex-1">
        {header}
        {largeTitle}
        <View className="flex-1 items-center justify-center gap-4 p-8">
          <Text className="text-center text-muted-foreground">{t('weightAnalysis.loadError')}</Text>
          <Button variant="tonal" onPress={refetch} label={t('common.retry')} />
        </View>
      </View>
    );
  }

  if (items.length === 0) {
    return (
      <View className="flex-1">
        {header}
        {largeTitle}
        <View
          className="flex-1 items-center justify-center gap-3 p-8"
          testID={testIds.weightAnalysis.empty}
        >
          <View className="mb-2 h-16 w-16 items-center justify-center rounded-full bg-primary/10">
            <Icon name="scale-balance" size={30} color={colors.primary} />
          </View>
          <Text variant="title3" className="text-center font-semibold">
            {t('weightAnalysis.emptyTitle')}
          </Text>
          <Text className="text-center text-muted-foreground">{t('weightAnalysis.emptyBody')}</Text>
          {isOwnedByUser ? (
            <Button
              className="mt-3"
              onPress={() => router.push({ pathname: '/item/new', params: { packId: id } })}
              label={t('weightAnalysis.addItem')}
            />
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      {header}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 px-4 pb-10 pt-4"
        testID={testIds.weightAnalysis.screen}
        {...appBarScroll}
      >
        {Platform.OS === 'android' ? <View className="-mx-4 -mt-4">{largeTitle}</View> : null}
        {/* Base weight */}
        <View className="rounded-xl border border-border bg-card p-4">
          <Text variant="subhead" className="text-muted-foreground">
            {t('weightAnalysis.baseWeight')}
          </Text>
          <View className="mt-1 flex-row flex-wrap items-center gap-3">
            <Text
              variant="largeTitle"
              className="font-bold"
              testID={testIds.weightAnalysis.baseWeight}
            >
              {weight(analysis.baseGrams)}
            </Text>
            <Pressable
              onPress={showClassInfo}
              accessibilityRole="button"
              accessibilityHint={t('weightAnalysis.classInfoHint')}
              className="flex-row items-center gap-1 rounded-lg bg-primary/10 px-3 py-1.5"
              testID={testIds.weightAnalysis.classChip}
            >
              <Text variant="footnote" className="font-semibold text-primary">
                {t(CLASS_LABEL_KEYS[analysis.baseClass])}
              </Text>
              <Icon name="information-outline" size={14} color={colors.primary} />
            </Pressable>
          </View>
          <View className="mt-4 flex-row border-t border-border pt-4">
            <Stat
              label={t('weightAnalysis.worn')}
              value={weight(analysis.wornGrams)}
              share={formatShare(analysis.wornGrams / analysis.totalGrams)}
            />
            <Stat
              label={t('weightAnalysis.consumable')}
              value={weight(analysis.consumableGrams)}
              share={formatShare(analysis.consumableGrams / analysis.totalGrams)}
            />
            <Stat label={t('weightAnalysis.total')} value={weight(analysis.totalGrams)} />
          </View>
        </View>

        {/* By category */}
        <View>
          <SectionTitle>{t('weightAnalysis.byCategory')}</SectionTitle>
          <View className="overflow-hidden rounded-xl border border-border bg-card">
            <View className="flex-row items-center justify-between gap-3 px-4 py-3">
              <Text className="flex-1">{t('weightAnalysis.includeWornAndConsumable')}</Text>
              <Toggle
                value={includeWornAndConsumable}
                onValueChange={setIncludeWornAndConsumable}
                testID={testIds.weightAnalysis.includeToggle}
              />
            </View>
            {analysis.categories.length === 0 ? (
              <Text className="px-4 pb-4 text-muted-foreground">
                {t('weightAnalysis.noBaseGear')}
              </Text>
            ) : (
              <>
                <View
                  className="mx-4 mb-4 h-4 flex-row overflow-hidden rounded-full bg-muted"
                  accessible
                  accessibilityLabel={analysis.slices
                    .map(
                      (slice) =>
                        `${slice.isOther ? t('weightAnalysis.other') : slice.name} ${formatShare(slice.share)}`,
                    )
                    .join(', ')}
                >
                  {analysis.slices.map((slice, index) => (
                    <Pressable
                      key={slice.name}
                      onPress={slice.isOther ? undefined : () => openCategory(slice.name)}
                      style={{
                        flexGrow: slice.grams,
                        flexBasis: 0,
                        backgroundColor: categoryColor({ index, isOther: slice.isOther }),
                        marginLeft: index === 0 ? 0 : 2,
                      }}
                    />
                  ))}
                </View>
                {analysis.categories.map((category) => (
                  <Pressable
                    key={category.name}
                    onPress={() => openCategory(category.name)}
                    className="flex-row items-center gap-3 border-t border-border px-4 py-3"
                    android_ripple={{ color: colors.grey5 }}
                    testID={testIds.weightAnalysis.categoryRow(category.name)}
                  >
                    <View
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: colorFor(category.name) }}
                    />
                    <View className="flex-1">
                      <Text numberOfLines={1}>
                        {category.name === OTHER_SLICE ? t('weightAnalysis.other') : category.name}
                      </Text>
                      <Text variant="footnote" className="text-muted-foreground">
                        {t('packs.itemsCount', { count: category.items.length })}
                      </Text>
                    </View>
                    <View className="items-end">
                      <Text className="font-medium">{weight(category.grams)}</Text>
                      <Text variant="footnote" className="text-muted-foreground">
                        {formatShare(category.share)}
                      </Text>
                    </View>
                    <Icon name="chevron-right" size={17} color={colors.grey} />
                  </Pressable>
                ))}
              </>
            )}
          </View>
        </View>

        {/* Heaviest items */}
        {analysis.heaviestItems.length > 0 ? (
          <View>
            <SectionTitle>{t('weightAnalysis.heaviestItems')}</SectionTitle>
            <View className="overflow-hidden rounded-xl border border-border bg-card">
              {analysis.heaviestItems.map((entry, index) => (
                <Pressable
                  key={entry.item.id}
                  onPress={isOwnedByUser ? () => openItem(entry.item.id) : undefined}
                  className={`flex-row items-center gap-3 px-4 py-3 ${index > 0 ? 'border-t border-border' : ''}`}
                  android_ripple={isOwnedByUser ? { color: colors.grey5 } : undefined}
                  testID={testIds.weightAnalysis.heaviestRow(entry.item.id)}
                >
                  <Text variant="footnote" className="w-5 text-muted-foreground">
                    {index + 1}
                  </Text>
                  <View className="flex-1">
                    <Text numberOfLines={1}>{entry.item.name}</Text>
                    <Text variant="footnote" className="text-muted-foreground" numberOfLines={1}>
                      {entry.item.quantity > 1
                        ? t('weightAnalysis.quantityInCategory', {
                            quantity: entry.item.quantity,
                            category: entry.item.category || t('weightAnalysis.uncategorized'),
                          })
                        : entry.item.category || t('weightAnalysis.uncategorized')}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className="font-medium">{weight(entry.grams)}</Text>
                    <Text variant="footnote" className="text-muted-foreground">
                      {formatShare(entry.shareOfTotal)}
                    </Text>
                  </View>
                  {isOwnedByUser ? (
                    <Icon name="chevron-right" size={17} color={colors.grey} />
                  ) : null}
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
      <Alert title="" buttons={[]} ref={classAlertRef} />
    </SafeAreaView>
  );
}

function Stat({ label, value, share }: { label: string; value: string; share?: string }) {
  return (
    <View className="flex-1">
      <Text variant="footnote" className="text-muted-foreground">
        {label}
      </Text>
      <Text className="mt-0.5 font-semibold">{value}</Text>
      {share ? (
        <Text variant="caption1" className="text-muted-foreground">
          {share}
        </Text>
      ) : null}
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text variant="subhead" className="mb-2 px-1 font-semibold text-primary">
      {children}
    </Text>
  );
}

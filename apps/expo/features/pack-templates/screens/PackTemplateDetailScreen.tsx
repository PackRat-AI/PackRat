import { useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { EmptyState, SectionHeader, TonalChip } from 'expo-app/components/md3';
import { CategoryGroupedItems } from 'expo-app/features/packs/components/CategoryGroupedItems';
import { WeightSummary } from 'expo-app/features/packs/components/WeightSummary';
import { computeWeightAnalysis } from 'expo-app/features/packs/utils/weightAnalysis';
import { ExtendedFab, FAB_CLEARANCE } from 'expo-app/features/trip-stats/components/StatsParts';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { NotFoundScreen } from 'expo-app/screens/NotFoundScreen';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AddPackTemplateItemActions from '../components/AddPackTemplateItemActions';
import { PackTemplateItemCard } from '../components/PackTemplateItemCard';
import { usePackTemplateDetails } from '../hooks';
import type { PackTemplateItem } from '../types';

export function PackTemplateDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const [activeTab, setActiveTab] = useState('all');
  const addPackTemplateItemActionsRef = useSheetRef();
  const { t } = useTranslation();

  const packTemplate = usePackTemplateDetails(id as string);

  const filteredItems = (() => {
    if (!packTemplate?.items) return [];
    switch (activeTab) {
      case 'worn':
        return packTemplate.items.filter((item) => item.worn);
      case 'consumable':
        return packTemplate.items.filter((item) => item.consumable);
      default:
        return packTemplate.items;
    }
  })();

  const handleItemPress = useCallback(
    (item: PackTemplateItem) => {
      router.push({
        pathname: '/templateItem/[id]',
        params: {
          id: item.id,
          packTemplateId: packTemplate.id,
        },
      });
    },
    [router, packTemplate.id],
  );

  if (!packTemplate) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center">
        <NotFoundScreen
          title={t('packTemplates.templateNotFound')}
          message={t('packTemplates.pleaseTryAgainLater')}
        />
      </SafeAreaView>
    );
  }

  const handleApply = () => {
    router.push({
      pathname: '/pack-templates/[id]/apply',
      params: { id: packTemplate.id },
    });
  };

  const analysis = computeWeightAnalysis({
    items: packTemplate.items ?? [],
    includeWornAndConsumable: true,
  });
  const itemCount = packTemplate.items?.length ?? 0;
  const filterValues = ['all', 'worn', 'consumable'] as const;

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <ScrollView contentContainerStyle={{ paddingBottom: FAB_CLEARANCE + 24 }}>
        {packTemplate.image ? (
          <Image
            source={{ uri: packTemplate.image }}
            style={{ width: '100%', aspectRatio: 16 / 9 }}
            resizeMode="cover"
          />
        ) : null}

        <View className="gap-2 px-4 pt-4">
          <Text variant="title1" className="font-semibold">
            {packTemplate.name}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            {packTemplate.isAppTemplate ? (
              <View testID={testIds.packTemplates.detailOfficialBadge}>
                <TonalChip
                  tone="primary"
                  icon="check-decagram"
                  label={t('packTemplates.official')}
                />
              </View>
            ) : null}
            {packTemplate.category ? (
              <TonalChip icon="tag-outline" label={packTemplate.category} />
            ) : null}
            {(packTemplate.tags ?? []).map((tag) => (
              <TonalChip key={tag} label={`#${tag}`} />
            ))}
          </View>
          {packTemplate.description ? (
            <Text wrap variant="body" className="text-muted-foreground">
              {packTemplate.description}
            </Text>
          ) : null}
        </View>

        <View className="flex-row px-4 pt-4">
          <Button
            className="flex-1"
            onPress={handleApply}
            testID={testIds.packTemplates.detailApplyBtn}
          >
            <Icon name="bag-personal-outline" size={18} />
            <Text>{t('packTemplates.applyToPack')}</Text>
          </Button>
        </View>

        <SectionHeader title={t('packs.weight')} />
        <WeightSummary analysis={analysis} />

        <SectionHeader title={t('packs.itemsCount', { count: itemCount })} />
        {itemCount > 0 ? (
          <View className="px-4 pb-2">
            <SegmentedControl
              values={[t('packs.filterAll'), t('packs.filterWorn'), t('packs.filterConsumable')]}
              selectedIndex={Math.max(0, (filterValues as readonly string[]).indexOf(activeTab))}
              onIndexChange={(index) => setActiveTab(filterValues[index] ?? 'all')}
            />
          </View>
        ) : null}
        {filteredItems.length > 0 ? (
          <CategoryGroupedItems
            items={filteredItems}
            renderItem={(item) => (
              <PackTemplateItemCard
                key={item.id}
                item={item}
                belongsToAppTemplate={packTemplate.isAppTemplate}
                onPress={handleItemPress}
              />
            )}
          />
        ) : itemCount === 0 ? (
          <EmptyState icon="clipboard-list-outline" title={t('packTemplates.emptyTitle')} />
        ) : (
          <View className="items-center p-8">
            <Text variant="body" className="text-muted-foreground">
              {t('packs.noItemsInFilter')}
            </Text>
          </View>
        )}
      </ScrollView>
      {!packTemplate.isAppTemplate ? (
        <ExtendedFab
          icon="plus"
          label={t('packs.addItem')}
          onPress={() => addPackTemplateItemActionsRef.current?.present()}
        />
      ) : null}
      <AddPackTemplateItemActions
        ref={addPackTemplateItemActionsRef}
        packTemplateId={id as string}
      />
    </SafeAreaView>
  );
}

import { use$ } from '@legendapp/state/react';
import { isDefined } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Text } from '@packrat/ui/src/text';
import { EmptyState, LinearProgress } from 'expo-app/components/md3';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { obs } from 'expo-app/lib/store';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CategoryGroupedItems } from '../components/CategoryGroupedItems';
import { PackItemCard } from '../components/PackItemCard';
import { usePackDetailsFromApi, usePackDetailsFromStore, usePackOwnershipCheck } from '../hooks';
import { packingModeStore } from '../store/packingMode';
import type { Pack, PackItem } from '../types';

const FILTERS = Object.freeze(['all', 'unpacked', 'packed'] as const);

/**
 * Packing a pack as its own checklist screen, like a list in Reminders or Keep: each tick is saved
 * as it happens, the header shows how far along you are, and Reset clears every tick.
 */
export function PackingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams();
  const id = (Array.isArray(params.id) ? params.id[0] : params.id) as string;
  const isOwnedByUser = usePackOwnershipCheck(id);
  const packFromStore = usePackDetailsFromStore(id);
  // A pack shared with me is read from the API; my ticks stay on this device either way.
  const { pack: packFromApi } = usePackDetailsFromApi({ id, enabled: !isOwnedByUser });
  // safe-cast: the API pack is the same record PackDetailScreen reads through the same cast; its
  // nullable text fields are only rendered, never written back.
  const pack = (isOwnedByUser ? packFromStore : packFromApi) as Pack | undefined;
  const packedItems = use$(obs({ store: packingModeStore, id })) ?? {};
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');

  if (!isDefined(pack)) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  }

  const items = pack.items ?? [];
  const packed = items.filter((item) => packedItems[item.id]).length;
  const total = items.length;
  const percentage = total > 0 ? Math.round((packed / total) * 100) : 0;
  const visible = items.filter((item) =>
    filter === 'unpacked'
      ? !packedItems[item.id]
      : filter === 'packed'
        ? packedItems[item.id]
        : true,
  );

  const toggle = (item: PackItem) => {
    if (!item.id) return;
    obs({ store: packingModeStore, id }).set({ ...packedItems, [item.id]: !packedItems[item.id] });
  };

  const confirmReset = () =>
    showAlert({
      title: t('packs.resetPackingTitle'),
      message: t('packs.resetPackingBody'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('packs.reset'),
          style: 'destructive',
          onPress: () => obs({ store: packingModeStore, id }).set({}),
        },
      ],
    });

  return (
    <SafeAreaView className="flex-1" edges={['bottom']}>
      <Stack.Screen
        options={{
          title: pack.name,
          headerRight: () =>
            packed > 0 ? (
              <Button variant="plain" onPress={confirmReset} testID={testIds.packs.resetPackingBtn}>
                <Text>{t('packs.reset')}</Text>
              </Button>
            ) : null,
        }}
      />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <View className="gap-2 px-4 pt-4 pb-2">
          <View className="flex-row items-baseline justify-between">
            <Text variant="title2" className="font-semibold">
              {packed === total && total > 0
                ? t('packs.allPacked')
                : t('packs.packedOf', { packed, total })}
            </Text>
            <Text variant="subhead" className="text-muted-foreground">
              {percentage}%
            </Text>
          </View>
          <LinearProgress value={percentage} />
        </View>
        {total > 0 ? (
          <View className="px-4 pt-2 pb-2">
            <SegmentedControl
              values={[t('packs.filterAll'), t('packs.filterUnpacked'), t('packs.filterPacked')]}
              selectedIndex={FILTERS.indexOf(filter)}
              onIndexChange={(index) => setFilter(FILTERS[index] ?? 'all')}
            />
          </View>
        ) : null}
        {visible.length > 0 ? (
          <CategoryGroupedItems
            items={visible}
            renderItem={(item) => (
              <PackItemCard
                key={item.id}
                item={item}
                dimOnSelect={!!packedItems[item.id]}
                onSelect={toggle}
                selected={!!packedItems[item.id]}
              />
            )}
          />
        ) : total === 0 ? (
          <EmptyState
            icon="bag-personal-outline"
            title={t('packs.emptyPackTitle')}
            body={t('packs.emptyPackBody')}
            action={
              <Button
                testID={testIds.packs.packingOpenPackBtn}
                onPress={() => router.replace({ pathname: '/pack/[id]', params: { id } })}
                label={t('packs.openPack')}
              />
            }
          />
        ) : (
          <View className="items-center p-8">
            <Text variant="body" className="text-muted-foreground">
              {t('packs.noItemsInFilter')}
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

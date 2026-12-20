import { use$ } from '@legendapp/state/react';
import type { GearItem } from '@packrat/schemas/gear';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import * as Burnt from 'burnt';
import { FilterChipRow } from 'expo-app/components/FilterChipRow';
import { Icon } from 'expo-app/components/Icon';
import { useAddGearToPackTemplate } from 'expo-app/features/pack-templates/hooks/useAddGearToPackTemplate';
import { packItemsStore } from 'expo-app/features/packs/store';
import { FullScreenDialogHeader } from 'expo-app/features/trip-stats/components/DialogParts';
import { SearchField } from 'expo-app/features/trip-stats/components/StatsParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GearRow } from '../components/GearRow';
import { useAddGearToPack } from '../hooks/useAddGearToPack';
import { useGearItems } from '../hooks/useGear';
import {
  filterGear,
  gearCategories,
  groupGearByCategory,
  isGearInPack,
  sortGear,
} from '../utils/gearInventory';
import { MessageState } from './GearInventoryScreen';

/**
 * Full-screen dialog to tick gear from the inventory into a pack or a template. In a pack, gear
 * already there shows as added and cannot be picked again; a template just lists the gear.
 * Retired gear is not offered.
 */
export function GearPickerScreen() {
  const { packId, packTemplateId } = useLocalSearchParams<{
    packId?: string;
    packTemplateId?: string;
  }>();
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const insets = useSafeAreaInsets();
  const { data: gear, isLoading } = useGearItems();
  const { addGearToPack } = useAddGearToPack();
  const addGearToPackTemplate = useAddGearToPackTemplate();
  const packItems = use$(() => Object.values(packItemsStore.get()));

  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const active = useMemo(() => (gear ?? []).filter((item) => item.status !== 'retired'), [gear]);
  const sections = useMemo(
    () =>
      groupGearByCategory(
        sortGear({
          items: filterGear({ items: active, filter: { query, categories, retired: false } }),
          sort: 'name',
        }),
      ),
    [active, query, categories],
  );
  const inPack = (item: GearItem) => !!packId && isGearInPack({ gear: item, packId, packItems });
  const allAdded = active.length > 0 && active.every(inPack);

  const toggle = (item: GearItem) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });

  const [isAdding, setIsAdding] = useState(false);

  const confirm = async () => {
    if (selected.size === 0 || isAdding) return;
    const picked = active.filter((item) => selected.has(item.id));
    if (packId) {
      addGearToPack({ gear: picked, packId });
    } else if (packTemplateId) {
      setIsAdding(true);
      const count = await addGearToPackTemplate({ gear: picked, packTemplateId });
      const itemWord = count === 1 ? t('packTemplates.item') : t('packTemplates.items');
      Burnt.toast({ title: t('packTemplates.addedItems', { count, itemWord }), preset: 'done' });
    } else {
      return;
    }
    router.back();
  };

  const count = selected.size;

  return (
    <View className="flex-1 bg-background" testID={testIds.gear.pickerScreen}>
      <Stack.Screen options={{ headerShown: false }} />
      <FullScreenDialogHeader title={t('gear.picker.title')} onClose={() => router.back()} />
      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : active.length === 0 ? (
        <MessageState
          icon="bag-personal-outline"
          title={t('gear.picker.emptyTitle')}
          body={t('gear.picker.emptyBody')}
        />
      ) : (
        <>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder={t('gear.picker.search')}
            testID={testIds.gear.pickerSearch}
          />
          <FilterChipRow
            options={gearCategories(active).map((category) => ({
              key: category,
              label: category,
              selected: categories.includes(category),
              testID: testIds.gear.categoryChip(category),
            }))}
            onToggle={(key) =>
              setCategories((current) =>
                current.includes(key) ? current.filter((c) => c !== key) : [...current, key],
              )
            }
          />
          {allAdded ? (
            <Text variant="subhead" className="px-4 pb-2 text-muted-foreground">
              {t('gear.picker.allAdded')}
            </Text>
          ) : null}
          <SectionList
            sections={sections}
            keyExtractor={(item) => item.id}
            stickySectionHeadersEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="pb-4"
            renderSectionHeader={({ section }) => (
              <Text
                variant="subhead"
                className="bg-background px-4 py-2 font-medium text-primary"
                accessibilityRole="header"
              >
                {section.key || t('gear.uncategorized')}
              </Text>
            )}
            renderItem={({ item }) => {
              const added = inPack(item);
              return (
                <GearRow
                  item={item}
                  selected={selected.has(item.id)}
                  disabled={added}
                  onPress={toggle}
                  testID={testIds.gear.pickerRow(item.id)}
                  trailing={
                    added ? (
                      <View className="flex-row items-center gap-1">
                        <Icon name="check" size={18} color={colors.grey} />
                        <Text variant="footnote" className="text-muted-foreground">
                          {t('gear.picker.added')}
                        </Text>
                      </View>
                    ) : undefined
                  }
                />
              );
            }}
            ListEmptyComponent={
              <MessageState
                icon="magnify"
                title={t('gear.noMatchesTitle')}
                body={t('gear.noMatchesBody')}
              />
            }
          />
          <View
            className="border-t border-border px-4 pt-3"
            style={{ paddingBottom: insets.bottom + 12 }}
          >
            <Button
              variant="filled"
              onPress={confirm}
              disabled={count === 0 || isAdding}
              testID={testIds.gear.pickerConfirm}
            >
              <Text>
                {count === 0 ? t('gear.picker.addNone') : t('gear.picker.addItems', { count })}
              </Text>
            </Button>
          </View>
        </>
      )}
    </View>
  );
}

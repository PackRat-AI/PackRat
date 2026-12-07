import { isArray } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { Text } from '@packrat/ui/src/text';
import {
  LeadingTile,
  ListCard,
  MetaRow,
  type OverflowAction,
  OverflowMenu,
  TonalChip,
  WeightSplitBar,
} from 'expo-app/components/md3';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useDeletePack, useDuplicatePack, usePackDetailsFromStore } from '../hooks';
import { usePackOwnershipCheck } from '../hooks/usePackOwnershipCheck';
import type { Pack, PackInStore } from '../types';
import { computeWeightAnalysis } from '../utils/weightAnalysis';

type PackCardProps = {
  pack: Pack | PackInStore;
  onPress?: (pack: Pack) => void;
  isGenUI?: boolean; // Used to tweak styling & layout when card is being used in a generative UI context.
  showDuplicateButton?: boolean;
};

/**
 * One pack in a list: a leading photo or backpack tile, the name and category, base and total
 * weight, item count, and a bar splitting the base weight by category.
 */
export function PackCard({
  pack: packArg,
  onPress,
  isGenUI = false,
  showDuplicateButton = false,
}: PackCardProps) {
  const deletePack = useDeletePack();
  const { duplicatePack, isLoading: isDuplicating } = useDuplicatePack();
  const formatGrams = useFormatGrams();
  const isOwnedByUser = usePackOwnershipCheck(packArg.id);
  const packFromStore = usePackDetailsFromStore(packArg.id); // Use pack from store if it's owned by the current user so that component observe changes to it and thus update properly.
  // safe-cast: when isOwnedByUser, packFromStore is a full Pack with computed weights;
  // when not owned, packArg is also accepted as Pack (caller must supply the full shape).
  const pack = (isOwnedByUser ? packFromStore : packArg) as Pack;

  const items = 'items' in pack && isArray(pack.items) ? pack.items : [];
  const segments = useMemo(
    () =>
      computeWeightAnalysis({ items, includeWornAndConsumable: false }).slices.map((slice) => ({
        key: slice.name,
        grams: slice.grams,
      })),
    [items],
  );

  const actions: OverflowAction[] = [
    ...(isOwnedByUser && !isGenUI
      ? [
          {
            key: 'edit',
            title: 'Edit',
            onPress: () => router.push({ pathname: '/pack/[id]/edit', params: { id: pack.id } }),
          },
          {
            key: 'delete',
            title: 'Delete',
            destructive: true,
            onPress: () =>
              showAlert({
                title: 'Delete this pack?',
                message: 'The pack and its item list are removed. This can’t be undone.',
                buttons: [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => deletePack(pack.id) },
                ],
              }),
          },
        ]
      : []),
    ...(!isOwnedByUser && showDuplicateButton
      ? [
          {
            key: 'duplicate',
            title: isDuplicating ? 'Copying…' : 'Copy to my packs',
            onPress: () => {
              if (!isDuplicating) duplicatePack(pack.id);
            },
          },
        ]
      : []),
  ];

  const itemCount = items.length;
  const baseWeight = 'baseWeight' in pack ? (pack.baseWeight ?? 0) : 0;
  const totalWeight = 'totalWeight' in pack ? (pack.totalWeight ?? 0) : 0;

  return (
    <ListCard testID={testIds.packs.listItem(pack.name)} onPress={() => onPress?.(pack)}>
      <View className="flex-row items-start gap-4">
        <LeadingTile image={pack.image} icon="bag-personal-outline" />
        <View className="flex-1 gap-1">
          <View className="flex-row items-start gap-2">
            <Text variant="callout" className="flex-1 font-medium" numberOfLines={2}>
              {pack.name}
            </Text>
            <OverflowMenu
              actions={actions}
              accessibilityLabel={`More actions for ${pack.name}`}
              testID={testIds.packs.moreActionsBtn}
            />
          </View>
          <MetaRow
            items={[
              pack.category ? { icon: 'tag-outline', label: pack.category } : null,
              {
                icon: 'format-list-bulleted',
                label: `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`,
              },
            ]}
          />
        </View>
      </View>

      <View className="mt-4 flex-row items-end justify-between gap-4">
        <View className="flex-row gap-6">
          <WeightFigure label="Base" value={formatGrams(baseWeight)} />
          <WeightFigure label="Total" value={formatGrams(totalWeight)} />
        </View>
        {pack.isPublic ? <TonalChip label="Public" icon="earth" /> : null}
      </View>
      <WeightSplitBar segments={segments} className="mt-3" />
    </ListCard>
  );
}

function WeightFigure({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text variant="caption1" className="text-muted-foreground">
        {label}
      </Text>
      <Text variant="body" className="font-semibold">
        {value}
      </Text>
    </View>
  );
}

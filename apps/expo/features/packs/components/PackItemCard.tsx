import { assertDefined } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { ListCard, type OverflowAction, OverflowMenu, TonalChip } from 'expo-app/components/md3';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import {
  useDeletePackItem,
  usePackItemDetailsFromStore,
  usePackItemOwnershipCheck,
} from '../hooks';
import type { PackItem } from '../types';
import { convertToGrams } from '../utils/convertToGrams';
import { formatAnalysisWeight } from '../utils/weightAnalysis';
import { PackItemImage } from './PackItemImage';

/** How an item shows in a shared pack: who added it, and API-backed edits for an editor. */
export type SharedItemOptions = {
  /** "Added by Sam", or null when unknown. */
  addedByLabel?: string | null;
  /** Set when the pack is shared with me and I may edit it: edits go to the API. */
  remote?: { onDelete: (item: PackItem) => void };
};

type Base = {
  item: PackItem;
  onPress?: (item: PackItem) => void;
  shared?: SharedItemOptions;
  isGenUI?: boolean; // Used to tweak styling & layout when card is being used in a generative UI context.
};

type PackItemCardProps =
  | Base
  | (Base & {
      onSelect: (item: PackItem) => void;
      selected: boolean;
      dimOnSelect?: boolean;
    });

/**
 * One pack item as an MD3 three-line list card: photo, name, weight × quantity with the category,
 * and Worn / Consumable chips. In selection mode a trailing check replaces the overflow menu.
 */
export function PackItemCard({
  item: itemArg,
  onPress,
  isGenUI = false,
  shared,
  ...restProps
}: PackItemCardProps) {
  const router = useRouter();
  const isOwnedByUser = usePackItemOwnershipCheck(itemArg.id);
  const itemFromStore = usePackItemDetailsFromStore(itemArg.id); // Use item from store if it's user owned so that component observe changes to it and thus update properly.
  const item = isOwnedByUser ? itemFromStore : itemArg; // Use passed item if it's not owned by the current user.
  assertDefined(item);

  const deleteItem = useDeletePackItem();
  const { colors } = useColorScheme();

  const isSelectable = 'onSelect' in restProps;
  const selected = isSelectable && restProps.selected;
  const dimmed = isSelectable && restProps.selected && restProps.dimOnSelect;

  const remote = shared?.remote;
  const actions: OverflowAction[] =
    remote && !isGenUI
      ? [
          {
            key: 'edit',
            icon: 'pencil-outline' as const,
            title: 'Edit',
            onPress: () =>
              router.push({
                pathname: '/item/[id]/edit',
                params: { id: item.id, packId: item.packId, remote: '1' },
              }),
          },
          {
            key: 'delete',
            icon: 'delete-outline' as const,
            title: 'Delete',
            destructive: true,
            onPress: () =>
              showAlert({
                title: 'Delete this item?',
                message: `${item.name} is removed from the pack for everyone.`,
                buttons: [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => remote.onDelete(item) },
                ],
              }),
          },
        ]
      : isOwnedByUser && !isGenUI
        ? [
            {
              key: 'edit',
              title: 'Edit',
              onPress: () =>
                router.push({
                  pathname: '/item/[id]/edit',
                  params: { id: item.id, packId: item.packId },
                }),
            },
            {
              key: 'delete',
              title: 'Delete',
              destructive: true,
              onPress: () =>
                showAlert({
                  title: 'Delete this item?',
                  message: `${item.name} is removed from the pack.`,
                  buttons: [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => deleteItem(item.id) },
                  ],
                }),
            },
          ]
        : [];

  return (
    <View testID={testIds.items.card(item.id)}>
      <ItemListCard
        name={item.name}
        category={item.category}
        weight={item.weight}
        weightUnit={item.weightUnit}
        quantity={item.quantity}
        worn={item.worn}
        consumable={item.consumable}
        supporting={shared?.addedByLabel ?? undefined}
        supportingTestID={testIds.sharedPacks.addedBy(item.id)}
        image={<PackItemImage item={item} className="h-14 w-14 rounded-xl" resizeMode="cover" />}
        selected={Boolean(selected)}
        dimmed={Boolean(dimmed)}
        onPress={() => (isSelectable ? restProps.onSelect(item) : onPress?.(item))}
        trailing={
          isSelectable ? (
            <Icon
              name={selected ? 'check-circle' : 'circle-outline'}
              size={24}
              color={selected && !dimmed ? colors.primary : colors.grey2}
            />
          ) : (
            <OverflowMenu
              actions={actions}
              accessibilityLabel={`More actions for ${item.name}`}
              testID={testIds.items.moreActionsBtn(item.id)}
            />
          )
        }
      />
    </View>
  );
}

/** The shared item row used by pack items and template items, so both read identically. */
export function ItemListCard({
  name,
  category,
  weight,
  weightUnit,
  quantity,
  worn,
  consumable,
  image,
  selected = false,
  dimmed = false,
  onPress,
  trailing,
  testID,
  labels,
  supporting,
  supportingTestID,
}: {
  name: string;
  category?: string | null;
  weight: number;
  weightUnit: string;
  quantity: number;
  worn: boolean;
  consumable: boolean;
  image: React.ReactNode;
  selected?: boolean;
  dimmed?: boolean;
  onPress?: () => void;
  trailing?: React.ReactNode;
  testID?: string;
  labels?: { worn: string; consumable: string };
  /** A further line, e.g. who added the item in a shared pack. */
  supporting?: string;
  supportingTestID?: string;
}) {
  const formatInUnit = useFormatGrams();
  const { unit } = useWeightUnit();
  // kg and lb drop to g and oz for small items, so a 5 g item never reads "0 kg".
  const formatGrams = (g: number) =>
    unit === 'kg' || unit === 'lb' ? formatAnalysisWeight({ grams: g, unit }) : formatInUnit(g);
  const grams = convertToGrams({ weight: Number(weight) || 0, unit: weightUnit });
  const weightLine = [
    quantity > 1 ? `${formatGrams(grams)} × ${quantity}` : formatGrams(grams),
    category,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <ListCard onPress={onPress} selected={selected} dimmed={dimmed} testID={testID}>
      <View className="flex-row items-center gap-4">
        {image}
        <View className="flex-1 gap-0.5">
          <Text variant="body" className="font-medium" numberOfLines={2}>
            {name}
          </Text>
          <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
            {weightLine}
          </Text>
          {supporting ? (
            <Text
              variant="footnote"
              className="text-muted-foreground"
              numberOfLines={1}
              testID={supportingTestID}
            >
              {supporting}
            </Text>
          ) : null}
          {worn || consumable ? (
            <View className="mt-1 flex-row gap-2">
              {worn ? (
                <TonalChip
                  label={labels?.worn ?? 'Worn'}
                  icon="tshirt-crew-outline"
                  tone="primary"
                />
              ) : null}
              {consumable ? (
                <TonalChip
                  label={labels?.consumable ?? 'Consumable'}
                  icon="food-apple-outline"
                  tone="neutral"
                />
              ) : null}
            </View>
          ) : null}
        </View>
        {trailing}
      </View>
    </ListCard>
  );
}

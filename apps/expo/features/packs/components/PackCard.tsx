import { isArray } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { Text } from '@packrat/ui/src/text';
import { ListCard, MetaRow, type OverflowAction, OverflowMenu } from 'expo-app/components/md3';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { t } from 'expo-app/lib/i18n';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useDeletePack, usePackDetailsFromStore } from '../hooks';
import { usePackOwnershipCheck } from '../hooks/usePackOwnershipCheck';
import type { Pack, PackInStore } from '../types';

type PackCardProps = {
  pack: Pack | PackInStore;
  onPress?: (pack: Pack) => void;
  isGenUI?: boolean; // Used to tweak styling & layout when card is being used in a generative UI context.
  /** Offers Duplicate in the ⋮ menu for a pack the viewer doesn't own. Omit to hide it. */
  onDuplicate?: (pack: Pack) => void;
  /** This card's pack is being duplicated right now. */
  isDuplicating?: boolean;
};

/**
 * One pack in a list, text first like a Keep note or a Strava activity: the name, category, item
 * count and visibility as quiet metadata, then base and total weight.
 */
export function PackCard({
  pack: packArg,
  onPress,
  isGenUI = false,
  onDuplicate,
  isDuplicating = false,
}: PackCardProps) {
  const deletePack = useDeletePack();
  const formatGrams = useFormatGrams();
  const isOwnedByUser = usePackOwnershipCheck(packArg.id);
  const packFromStore = usePackDetailsFromStore(packArg.id); // Use pack from store if it's owned by the current user so that component observe changes to it and thus update properly.
  // safe-cast: when isOwnedByUser, packFromStore is a full Pack with computed weights;
  // when not owned, packArg is also accepted as Pack (caller must supply the full shape).
  const pack = (isOwnedByUser ? packFromStore : packArg) as Pack;

  const items = 'items' in pack && isArray(pack.items) ? pack.items : [];

  const actions: OverflowAction[] = [
    ...(isOwnedByUser && !isGenUI
      ? [
          {
            key: 'edit',
            icon: 'pencil-outline' as const,
            title: 'Edit',
            onPress: () => router.push({ pathname: '/pack/[id]/edit', params: { id: pack.id } }),
          },
          {
            key: 'delete',
            icon: 'delete-outline' as const,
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
    ...(!isOwnedByUser && !isGenUI && onDuplicate
      ? [
          {
            key: 'duplicate',
            icon: 'content-copy' as const,
            title: t('sharedPacks.detail.copyToMyPacks'),
            onPress: () => {
              if (!isDuplicating) onDuplicate(pack);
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
      <View className="gap-1">
        <View className="flex-row items-start gap-2">
          <Text variant="callout" className="flex-1 font-medium" numberOfLines={2}>
            {pack.name}
          </Text>
          {isDuplicating ? (
            <View className="-my-3 -mr-3 h-12 w-12 items-center justify-center">
              <ActivityIndicator size="small" />
            </View>
          ) : (
            <OverflowMenu
              actions={actions}
              accessibilityLabel={`More actions for ${pack.name}`}
              testID={testIds.packs.cardMenuBtn(pack.id)}
            />
          )}
        </View>
        <MetaRow
          items={[
            pack.category ? { icon: 'tag-outline', label: pack.category } : null,
            {
              icon: 'format-list-bulleted' as const,
              label: `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`,
            },
            pack.isPublic ? { icon: 'earth', label: 'Public' } : null,
          ]}
        />
      </View>

      <View className="mt-4 flex-row gap-6">
        <WeightFigure label="Base" value={formatGrams(baseWeight)} />
        <WeightFigure label="Total" value={formatGrams(totalWeight)} />
      </View>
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

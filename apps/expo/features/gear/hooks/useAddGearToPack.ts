import { clientEnvs } from '@packrat/env/expo-client';
import { isRemoteUrl } from '@packrat/guards';
import type { GearItem } from '@packrat/schemas/gear';
import * as Sentry from '@sentry/react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useDeletePackItem } from 'expo-app/features/packs/hooks/useDeletePackItem';
import { packItemsStore } from 'expo-app/features/packs/store';
import { writePackItem } from 'expo-app/features/packs/utils/writePackItem';
import { useCallback } from 'react';
import { GEAR_QUERY_KEY } from '../api';
import { isGearInPack } from '../utils/gearInventory';
import { useGearMutations } from './useGear';

/**
 * A pack item stores a photo either as a remote URL or as a file it uploads itself. Gear photos
 * are already uploaded, so the pack gets the public URL and never tries to upload it again.
 */
export function gearImageUrl(gear: Pick<GearItem, 'image' | 'userId'>): string | null {
  if (!gear.image) return null;
  if (isRemoteUrl(gear.image)) return gear.image;
  return `${clientEnvs.EXPO_PUBLIC_R2_PUBLIC_URL}/${gear.userId}-${gear.image}`;
}

/**
 * Puts owned gear into a pack, each linked to its inventory item, quantity one, under its
 * inventory category. Gear already in the pack is skipped. Returns the new pack item ids, which
 * an Undo removes again.
 */
export function useAddGearToPack() {
  const { markInPack } = useGearMutations();
  const deletePackItem = useDeletePackItem();
  const queryClient = useQueryClient();

  const addGearToPack = useCallback(
    ({ gear, packId }: { gear: readonly GearItem[]; packId: string }) => {
      const packItems = Object.values(packItemsStore.peek());
      const toAdd = gear.filter((item) => !isGearInPack({ gear: item, packId, packItems }));
      Sentry.addBreadcrumb({
        category: 'gearInventory',
        message: 'Add gear to pack',
        level: 'info',
        data: { packId, requested: gear.length, added: toAdd.length },
      });
      const created = toAdd.map((item) =>
        writePackItem({
          packId,
          itemData: {
            name: item.name,
            weight: item.weight,
            weightUnit: item.weightUnit,
            quantity: 1,
            category: item.category ?? undefined,
            consumable: false,
            worn: false,
            notes: undefined,
            image: gearImageUrl(item),
            catalogItemId: item.catalogItemId ?? undefined,
            gearItemId: item.id,
          },
        }),
      );
      markInPack(
        toAdd.map((item) => item.id),
        packId,
      );
      return created.map((item) => item.id);
    },
    [markInPack],
  );

  const undoAdd = useCallback(
    async (packItemIds: readonly string[]) => {
      await Promise.all(packItemIds.map((id) => deletePackItem(id)));
      await queryClient.invalidateQueries({ queryKey: GEAR_QUERY_KEY });
    },
    [deletePackItem, queryClient],
  );

  return { addGearToPack, undoAdd };
}

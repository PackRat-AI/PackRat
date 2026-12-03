import { fromZod } from '@packrat/guards';
import { WeightUnitSchema } from '@packrat/schemas/constants';
import type { GearItem } from '@packrat/schemas/gear';
import { displayWeight, normalize, parseWeightUnit } from '@packrat/units';
import * as Sentry from '@sentry/react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { newGearId, useGearMutations } from 'expo-app/features/gear/hooks/useGear';
import { useDeletePackItem } from 'expo-app/features/packs/hooks/useDeletePackItem';
import { useUpdatePackItem } from 'expo-app/features/packs/hooks/useUpdatePackItem';
import type { PackItem } from 'expo-app/features/packs/types';
import { writePackItem } from 'expo-app/features/packs/utils/writePackItem';
import { useCallback } from 'react';
import { cacheCatalogItemImage } from '../lib/cacheCatalogItemImage';
import type { CatalogItem } from '../types';
import { defaultCategory } from '../utils/addToPack';

export interface AddCatalogItemInput {
  catalogItem: CatalogItem;
  packId: string;
  quantity: number;
  category: string;
  worn: boolean;
  consumable: boolean;
  notes: string;
  /** The pack's existing entry to raise the quantity of, instead of adding a second one. */
  bump?: PackItem;
  /** The user's own inventory item for this product, which the pack entry links to. */
  ownedGear?: GearItem;
  /** Not owned yet: also add it to Gear Inventory and link the pack entry to it. */
  addToGear: boolean;
}

/**
 * Adds a catalog product to a pack, linked to the user's Gear Inventory, and returns the Undo
 * that takes it all back: the pack entry (or the quantity it added) and any gear it created.
 */
export function useAddCatalogItemToPack() {
  const queryClient = useQueryClient();
  const gear = useGearMutations();
  const updatePackItem = useUpdatePackItem();
  const deletePackItem = useDeletePackItem();
  const { unit } = useWeightUnit();

  const bumpUsage = useCallback(
    (catalogItemId: number, delta: number) =>
      queryClient.setQueryData<CatalogItem>(['catalogItem', String(catalogItemId)], (old) =>
        old ? { ...old, usageCount: Math.max(0, (old.usageCount ?? 0) + delta) } : old,
      ),
    [queryClient],
  );

  return useCallback(
    async (input: AddCatalogItemInput): Promise<() => Promise<void>> => {
      const { catalogItem, packId, bump } = input;
      Sentry.addBreadcrumb({
        category: 'catalog',
        message: bump ? 'Raise pack item quantity' : 'Add catalog item to pack',
        level: 'info',
        data: { packId, catalogItemId: catalogItem.id, addToGear: input.addToGear },
      });

      if (bump) {
        const previous = bump;
        updatePackItem({ ...previous, quantity: previous.quantity + input.quantity });
        return async () => {
          updatePackItem(previous);
        };
      }

      let gearItemId = input.ownedGear?.id;
      let createdGearId: string | undefined;
      if (!gearItemId && input.addToGear) {
        try {
          const created = await gear.create({
            id: newGearId(),
            name: catalogItem.name,
            brand: catalogItem.brand,
            category: input.category.trim() || defaultCategory(catalogItem.categories) || null,
            weight: catalogItem.weight ?? 0,
            weightUnit: fromZod(WeightUnitSchema)(catalogItem.weightUnit) ?? 'g',
            quantity: 1,
            image: catalogItem.images?.[0] ?? null,
            catalogItemId: catalogItem.id,
          });
          gearItemId = created.id;
          createdGearId = created.id;
        } catch (error) {
          // The pack entry still goes in; it is linked to the inventory the next time it syncs.
          Sentry.captureException(error, {
            tags: { feature: 'catalog', action: 'addToPackCreateGear' },
            extra: { catalogItemId: catalogItem.id },
          });
        }
      }

      const image = await cacheCatalogItemImage(catalogItem.images?.[0]);
      const packItem = writePackItem({
        packId,
        itemData: {
          name: catalogItem.name,
          description: catalogItem.description ?? undefined,
          weight: displayWeight({
            grams: normalize({
              weight: catalogItem.weight || 0,
              unit: parseWeightUnit({ value: catalogItem.weightUnit }),
            }),
            unit,
          }),
          weightUnit: unit,
          quantity: input.quantity,
          category: input.category.trim(),
          consumable: input.consumable,
          worn: input.worn,
          notes: input.notes.trim() || undefined,
          image,
          catalogItemId: catalogItem.id,
          gearItemId,
        },
      });
      bumpUsage(catalogItem.id, 1);
      if (gearItemId) gear.markInPack([gearItemId], packId);

      return async () => {
        await deletePackItem(packItem.id);
        bumpUsage(catalogItem.id, -1);
        if (createdGearId) await gear.remove([createdGearId]);
      };
    },
    [gear, updatePackItem, deletePackItem, bumpUsage, unit],
  );
}

import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PackItemInput } from 'expo-app/features/packs/types';
import { apiClient } from 'expo-app/lib/api/packrat';
import { nanoid } from 'nanoid';
import { sharedPacksKeys } from './queryKeys';
import { sharedPacksRequest } from './request';

/** The fields an editor can change on an item in someone else's pack. */
export type SharedPackItemChanges = Partial<
  Pick<
    PackItemInput,
    'name' | 'weight' | 'weightUnit' | 'quantity' | 'category' | 'consumable' | 'worn' | 'notes'
  >
> & { description?: string; image?: string | null };

/**
 * Item writes for a pack shared with me, where the pack is not in my local store: each goes
 * straight to the API and refreshes the pack, so the next read shows everyone's latest.
 */
export function useSharedPackItemActions(packId: string) {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['pack', packId] }),
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('with-me') }),
    ]);

  const createItem = useMutation({
    mutationFn: (item: PackItemInput) =>
      sharedPacksRequest({
        action: 'sharedPack.createItem',
        extra: { packId },
        request: () =>
          apiClient.packs({ packId }).items.post({
            id: nanoid(),
            name: item.name,
            description: item.description ?? undefined,
            weight: item.weight,
            weightUnit: item.weightUnit,
            quantity: item.quantity,
            category: item.category,
            consumable: item.consumable,
            worn: item.worn,
            notes: item.notes,
            image: item.image ?? null,
            catalogItemId: item.catalogItemId ?? null,
          }),
      }),
    onSettled: refresh,
  });

  const updateItem = useMutation({
    mutationFn: ({ itemId, changes }: { itemId: string; changes: SharedPackItemChanges }) =>
      sharedPacksRequest({
        action: 'sharedPack.updateItem',
        extra: { packId, itemId },
        request: () => apiClient.packs.items({ itemId }).patch(changes),
      }),
    onSuccess: (_data, { itemId }) => queryClient.invalidateQueries({ queryKey: ['pack', itemId] }),
    onSettled: refresh,
  });

  const deleteItem = useMutation({
    mutationFn: (itemId: string) =>
      sharedPacksRequest({
        action: 'sharedPack.deleteItem',
        extra: { packId, itemId },
        request: () => apiClient.packs.items({ itemId }).delete(),
      }),
    onSettled: refresh,
  });

  return { createItem, updateItem, deleteItem };
}

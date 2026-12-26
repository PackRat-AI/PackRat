import type { CreateGearItemBody, GearItem, UpdateGearItemBody } from '@packrat/schemas/gear';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { userStore } from 'expo-app/features/auth/store';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';
import { nanoid } from 'nanoid';
import { useCallback } from 'react';
import { createGear, deleteGear, GEAR_QUERY_KEY, listGear, updateGear } from '../api';
import {
  buildOptimisticGear,
  linkGearToPack,
  patchGear,
  removeGear,
  upsertGear,
} from '../utils/gearInventory';

/** The user's owned gear. Off (no request) while Gear Inventory is switched off. */
export function useGearItems() {
  const enabled = useFeatureFlag('enableGearInventory');
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();
  return useQuery({
    queryKey: GEAR_QUERY_KEY,
    queryFn: listGear,
    enabled: enabled && isQueryEnabledWithAccessToken,
    staleTime: 30_000,
  });
}

export function useGearItem(id: string | undefined) {
  const query = useGearItems();
  return { ...query, data: query.data?.find((item) => item.id === id) };
}

type Snapshot = { previous: GearItem[] | undefined };

/**
 * Every gear write, each applied to the cache before the request and rolled back if it fails.
 * Ids are minted here so an optimistic row and the server row share one id.
 */
export function useGearMutations() {
  const queryClient = useQueryClient();

  const snapshot = useCallback(async (): Promise<Snapshot> => {
    await queryClient.cancelQueries({ queryKey: GEAR_QUERY_KEY });
    return { previous: queryClient.getQueryData<GearItem[]>(GEAR_QUERY_KEY) };
  }, [queryClient]);

  const setGear = useCallback(
    (update: (items: GearItem[] | undefined) => GearItem[]) =>
      queryClient.setQueryData<GearItem[]>(GEAR_QUERY_KEY, update),
    [queryClient],
  );

  // React Query passes (error, variables, context); only the snapshot matters here.
  const rollback = (...[, , context]: [unknown, unknown, Snapshot | undefined]) => {
    if (context) queryClient.setQueryData(GEAR_QUERY_KEY, context.previous);
  };
  const settle = () => queryClient.invalidateQueries({ queryKey: GEAR_QUERY_KEY });

  const create = useMutation({
    mutationFn: createGear,
    onMutate: async (body: CreateGearItemBody) => {
      const context = await snapshot();
      const { id, ...fields } = body;
      setGear((items) =>
        upsertGear({
          items,
          item: buildOptimisticGear({
            id,
            userId: userStore.id.peek() ?? '',
            now: new Date().toISOString(),
            fields,
          }),
        }),
      );
      return context;
    },
    onSuccess: (item) => setGear((items) => upsertGear({ items, item })),
    onError: rollback,
    onSettled: settle,
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateGearItemBody }) =>
      updateGear({ id, body }),
    onMutate: async ({ id, body }) => {
      const context = await snapshot();
      const { deleted: _deleted, ...patch } = body;
      setGear((items) => patchGear({ items, ids: [id], patch }));
      return context;
    },
    onError: rollback,
    onSettled: settle,
  });

  const remove = useMutation({
    mutationFn: async (ids: readonly string[]) => {
      await Promise.all(ids.map((id) => deleteGear(id)));
    },
    onMutate: async (ids: readonly string[]) => {
      const context = await snapshot();
      setGear((items) => removeGear({ items, ids }));
      return context;
    },
    onError: rollback,
    onSettled: settle,
  });

  /** Undo for a delete: puts the rows back at once, then restores them on the server. */
  const restore = useMutation({
    mutationFn: async (items: readonly GearItem[]) => {
      await Promise.all(items.map((item) => updateGear({ id: item.id, body: { deleted: false } })));
    },
    onMutate: async (restored: readonly GearItem[]) => {
      const context = await snapshot();
      setGear((items) =>
        restored.reduce((list, item) => upsertGear({ items: list, item }), items ?? []),
      );
      return context;
    },
    onError: rollback,
    onSettled: settle,
  });

  /** Writes several items the same way, e.g. retire or recategorise a selection. */
  const updateMany = useMutation({
    mutationFn: async ({ ids, body }: { ids: readonly string[]; body: UpdateGearItemBody }) => {
      await Promise.all(ids.map((id) => updateGear({ id, body })));
    },
    onMutate: async ({ ids, body }) => {
      const context = await snapshot();
      const { deleted: _deleted, ...patch } = body;
      setGear((items) => patchGear({ items, ids, patch }));
      return context;
    },
    onError: rollback,
    onSettled: settle,
  });

  /** Local-only: records that gear joined a pack until the next refetch confirms it. */
  const markInPack = useCallback(
    (gearIds: readonly string[], packId: string) =>
      setGear((items) => linkGearToPack({ items, gearIds, packId })),
    [setGear],
  );

  return {
    create: create.mutateAsync,
    update: update.mutateAsync,
    remove: remove.mutateAsync,
    restore: restore.mutateAsync,
    updateMany: updateMany.mutateAsync,
    markInPack,
    isSaving: create.isPending || update.isPending,
  };
}

export const newGearId = () => nanoid();

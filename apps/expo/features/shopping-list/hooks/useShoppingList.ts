import type {
  CreateShoppingListItemBody,
  ShoppingListItem,
  UpdateShoppingListItemBody,
} from '@packrat/schemas/shoppingList';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { userStore } from 'expo-app/features/auth/store';
import { GEAR_QUERY_KEY } from 'expo-app/features/gear/api';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';
import { nanoid } from 'nanoid';
import { useCallback } from 'react';
import {
  createShoppingItem,
  deleteShoppingItem,
  listShoppingItems,
  SHOPPING_LIST_QUERY_KEY,
  updateShoppingItem,
} from '../api';
import {
  buildOptimisticShoppingItem,
  patchShoppingItems,
  removeShoppingItems,
  upsertShoppingItem,
} from '../utils/shoppingList';

/** The user's shopping list. Off (no request) while the Shopping List is switched off. */
export function useShoppingList() {
  const enabled = useFeatureFlag('enableShoppingList');
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();
  return useQuery({
    queryKey: SHOPPING_LIST_QUERY_KEY,
    queryFn: listShoppingItems,
    enabled: enabled && isQueryEnabledWithAccessToken,
    staleTime: 30_000,
  });
}

export function useShoppingItem(id: string | undefined) {
  const query = useShoppingList();
  return { ...query, data: query.data?.find((item) => item.id === id) };
}

type Snapshot = { previous: ShoppingListItem[] | undefined };

/** Every shopping-list write, applied to the cache first and rolled back on failure. */
export function useShoppingListMutations() {
  const queryClient = useQueryClient();

  const snapshot = useCallback(async (): Promise<Snapshot> => {
    await queryClient.cancelQueries({ queryKey: SHOPPING_LIST_QUERY_KEY });
    return { previous: queryClient.getQueryData<ShoppingListItem[]>(SHOPPING_LIST_QUERY_KEY) };
  }, [queryClient]);

  const setItems = useCallback(
    (update: (items: ShoppingListItem[] | undefined) => ShoppingListItem[]) =>
      queryClient.setQueryData<ShoppingListItem[]>(SHOPPING_LIST_QUERY_KEY, update),
    [queryClient],
  );

  // React Query passes (error, variables, context); only the snapshot matters here.
  const rollback = (...[, , context]: [unknown, unknown, Snapshot | undefined]) => {
    if (context) queryClient.setQueryData(SHOPPING_LIST_QUERY_KEY, context.previous);
  };
  const settle = () => queryClient.invalidateQueries({ queryKey: SHOPPING_LIST_QUERY_KEY });

  const create = useMutation({
    mutationFn: createShoppingItem,
    onMutate: async (body: CreateShoppingListItemBody) => {
      const context = await snapshot();
      const { id, ...fields } = body;
      setItems((items) =>
        upsertShoppingItem({
          items,
          item: buildOptimisticShoppingItem({
            id,
            userId: userStore.id.peek() ?? '',
            now: new Date().toISOString(),
            fields,
          }),
        }),
      );
      return context;
    },
    onSuccess: (item) => setItems((items) => upsertShoppingItem({ items, item })),
    onError: rollback,
    onSettled: settle,
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateShoppingListItemBody }) =>
      updateShoppingItem({ id, body }),
    onMutate: async ({ id, body }) => {
      const context = await snapshot();
      const { deleted: _deleted, ...patch } = body;
      setItems((items) => patchShoppingItems({ items, ids: [id], patch }));
      return context;
    },
    onError: rollback,
    onSettled: settle,
  });

  /**
   * Ticks or unticks an item. A tick mints the gear item's id here so the server creates the owned
   * gear with it; an untick has the server remove that gear again. Either way the inventory changes.
   */
  const setPurchased = useMutation({
    mutationFn: ({ id, purchased }: { id: string; purchased: boolean }) =>
      updateShoppingItem({
        id,
        body: purchased
          ? { purchasedAt: new Date().toISOString(), gearItemId: nanoid() }
          : { purchasedAt: null },
      }),
    onMutate: async ({ id, purchased }) => {
      const context = await snapshot();
      setItems((items) =>
        patchShoppingItems({
          items,
          ids: [id],
          patch: {
            purchasedAt: purchased ? new Date().toISOString() : null,
            ...(purchased ? {} : { gearItemId: null }),
          },
        }),
      );
      return context;
    },
    onSuccess: (item) => setItems((items) => upsertShoppingItem({ items, item })),
    onError: rollback,
    onSettled: async () => {
      await Promise.all([settle(), queryClient.invalidateQueries({ queryKey: GEAR_QUERY_KEY })]);
    },
  });

  const remove = useMutation({
    mutationFn: async (ids: readonly string[]) => {
      await Promise.all(ids.map((id) => deleteShoppingItem(id)));
    },
    onMutate: async (ids: readonly string[]) => {
      const context = await snapshot();
      setItems((items) => removeShoppingItems({ items, ids }));
      return context;
    },
    onError: rollback,
    onSettled: settle,
  });

  const restore = useMutation({
    mutationFn: async (items: readonly ShoppingListItem[]) => {
      await Promise.all(
        items.map((item) => updateShoppingItem({ id: item.id, body: { deleted: false } })),
      );
    },
    onMutate: async (restored: readonly ShoppingListItem[]) => {
      const context = await snapshot();
      setItems((items) =>
        restored.reduce((list, item) => upsertShoppingItem({ items: list, item }), items ?? []),
      );
      return context;
    },
    onError: rollback,
    onSettled: settle,
  });

  return {
    create: create.mutateAsync,
    update: update.mutateAsync,
    setPurchased: setPurchased.mutateAsync,
    remove: remove.mutateAsync,
    restore: restore.mutateAsync,
    isSaving: create.isPending || update.isPending,
  };
}

export const newShoppingItemId = () => nanoid();

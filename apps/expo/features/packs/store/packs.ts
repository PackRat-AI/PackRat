import { observable, syncState } from '@legendapp/state';
import { syncObservable } from '@legendapp/state/sync';
import { syncedCrud } from '@legendapp/state/sync-plugins/crud';
import { PackWithWeightsSchema } from '@packrat/schemas/packs';
import { canSync } from 'expo-app/features/auth/store';
import { apiClient } from 'expo-app/lib/api/packrat';
import { persistPlugin } from 'expo-app/lib/persist-plugin';
import { reconcileFullList } from 'expo-app/lib/utils/reconcileFullList';
import type { PackInStore } from '../types';

export const packsStore = observable<Record<string, PackInStore>>({});

const listPacks = async (): Promise<PackInStore[] | null> => {
  const listedAt = Date.now();
  const { data, error } = await apiClient.packs.get({ query: { includePublic: 0 } });
  if (error) throw new Error(`Failed to list packs: ${error.value}`);
  // safe-cast: Zod parse validates the shape; PackInStore extends the Zod-inferred type with local store fields
  const remote = PackWithWeightsSchema.array().parse(data) as unknown as PackInStore[];
  return reconcileFullList({ store: packsStore, remote, listedAt });
};

const createPack = async (packData: PackInStore): Promise<PackInStore | null> => {
  const { data, error } = await apiClient.packs.post({
    id: packData.id,
    name: packData.name,
    description: packData.description ?? undefined,
    category: packData.category ?? undefined,
    isPublic: packData.isPublic,
    image: packData.image,
    tags: packData.tags ?? undefined,
    localCreatedAt: packData.localCreatedAt ?? new Date().toISOString(),
    localUpdatedAt: packData.localUpdatedAt ?? new Date().toISOString(),
  });
  if (error) throw new Error(`Failed to create pack: ${error.value}`);
  // safe-cast: Zod parse validates the shape; PackInStore extends the Zod-inferred type with local store fields
  return PackWithWeightsSchema.parse(data) as unknown as PackInStore;
};

const updatePack = async ({ id, ...data }: Partial<PackInStore>): Promise<PackInStore | null> => {
  const { data: result, error } = await apiClient.packs({ packId: String(id) }).put({
    ...(data.name !== undefined ? { name: data.name } : {}),
    ...(data.description !== undefined ? { description: data.description ?? undefined } : {}),
    ...(data.category !== undefined ? { category: data.category ?? undefined } : {}),
    ...(data.isPublic !== undefined ? { isPublic: data.isPublic } : {}),
    ...(data.image !== undefined ? { image: data.image } : {}),
    ...(data.tags !== undefined ? { tags: data.tags ?? undefined } : {}),
    ...(data.deleted !== undefined ? { deleted: data.deleted } : {}),
    ...(data.localUpdatedAt ? { localUpdatedAt: data.localUpdatedAt } : {}),
  });
  if (error) throw new Error(`Failed to update pack: ${error.value}`);
  // safe-cast: Zod parse validates the shape; PackInStore extends the Zod-inferred type with local store fields
  return PackWithWeightsSchema.parse(result) as unknown as PackInStore;
};

syncObservable(
  packsStore,
  syncedCrud({
    fieldUpdatedAt: 'updatedAt',
    fieldCreatedAt: 'createdAt',
    fieldDeleted: 'deleted',
    mode: 'merge',
    persist: {
      plugin: persistPlugin,
      retrySync: true,
      name: 'packs',
    },
    waitFor: canSync,
    waitForSet: canSync,
    retry: {
      infinite: true,
      backoff: 'exponential',
      maxDelay: 30000,
    },
    list: listPacks,
    create: createPack,
    update: updatePack,
    changesSince: 'last-sync',
    subscribe: ({ refresh }) => {
      const intervalId = setInterval(() => {
        refresh();
      }, 30000);

      return () => {
        clearInterval(intervalId);
      };
    },
  }),
);

export const packsSyncState = syncState(packsStore);

export type PacksStore = typeof packsStore;

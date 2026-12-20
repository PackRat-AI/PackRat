import { observable, syncState } from '@legendapp/state';
import { syncObservable } from '@legendapp/state/sync';
import { syncedCrud } from '@legendapp/state/sync-plugins/crud';
import { isRemoteUrl } from '@packrat/guards';
import { PackItemSchema, PackWithWeightsSchema } from '@packrat/schemas/packs';
import { canSync } from 'expo-app/features/auth/store';
import { apiClient } from 'expo-app/lib/api/packrat';
import { persistPlugin } from 'expo-app/lib/persist-plugin';
import ImageCacheManager from 'expo-app/lib/utils/ImageCacheManager';
import { reconcileFullList } from 'expo-app/lib/utils/reconcileFullList';
import type { PackItem } from '../types';
import { uploadImage } from '../utils';

export const packItemsStore = observable<Record<string, PackItem>>({});

const listAllPackItems = async (): Promise<PackItem[] | null> => {
  const listedAt = Date.now();
  const { data, error } = await apiClient.packs.get({ query: { includePublic: 0 } });
  if (error) throw new Error(`Failed to list packitems: ${error.value}`);
  const remote = PackWithWeightsSchema.array()
    .parse(data)
    // safe-cast: Zod parse validates the shape; PackItem extends the Zod-inferred type
    .flatMap((pack) => pack.items ?? []) as unknown as PackItem[];
  return reconcileFullList({ store: packItemsStore, remote, listedAt });
};

const createPackItem = async ({ packId, ...data }: PackItem): Promise<PackItem | null> => {
  if (data.image && !isRemoteUrl(data.image)) {
    await uploadImage({
      fileName: data.image,
      uri: `${ImageCacheManager.cacheDirectory}${data.image}`,
    });
  }
  const { data: result, error } = await apiClient
    .packs({ packId: String(packId) })
    .items.post(data);
  if (error) throw new Error(`Failed to create pack item: ${error.value}`);
  // safe-cast: Zod parse validates the shape; PackItem extends the Zod-inferred type
  return PackItemSchema.parse(result) as unknown as PackItem;
};

const updatePackItem = async ({ id, ...data }: PackItem): Promise<PackItem | null> => {
  if (data.image && !isRemoteUrl(data.image)) {
    await uploadImage({
      fileName: data.image,
      uri: `${ImageCacheManager.cacheDirectory}${data.image}`,
    });
  }
  const { data: result, error } = await apiClient.packs.items({ itemId: String(id) }).patch(data);
  if (error) throw new Error(`Failed to update pack item: ${error.value}`);
  // safe-cast: Zod parse validates the shape; PackItem extends the Zod-inferred type
  return PackItemSchema.parse(result) as unknown as PackItem;
};

syncObservable(
  packItemsStore,
  syncedCrud({
    fieldUpdatedAt: 'updatedAt',
    fieldCreatedAt: 'createdAt',
    fieldDeleted: 'deleted',
    updatePartial: true,
    mode: 'merge',
    persist: {
      plugin: persistPlugin,
      retrySync: true,
      name: 'packItems',
    },
    waitFor: canSync,
    waitForSet: canSync,
    retry: {
      infinite: true, // Keep retrying until it saves
      backoff: 'exponential',
      maxDelay: 30000,
    },
    list: listAllPackItems,
    create: createPackItem,
    update: updatePackItem,
    changesSince: 'last-sync',
    subscribe: ({ refresh }) => {
      const intervalId = setInterval(() => {
        refresh();
      }, 30000); // 30 seconds interval

      return () => {
        clearInterval(intervalId);
      };
    },
  }),
);

export function getPackItems(id: string) {
  return Object.values(packItemsStore.get()).filter((item) => item.packId === id && !item.deleted);
}

export const packItemsSyncState = syncState(packItemsStore);

export type PackItemsStore = typeof packItemsStore;

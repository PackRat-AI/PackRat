import { observable, syncState } from '@legendapp/state';
import { syncObservable } from '@legendapp/state/sync';
import { syncedCrud } from '@legendapp/state/sync-plugins/crud';
import { PackTemplateSchema, PackTemplateWithItemsSchema } from '@packrat/schemas/packTemplates';
import { canSync } from 'expo-app/features/auth/store';
import { apiClient } from 'expo-app/lib/api/packrat';
import { persistPlugin } from 'expo-app/lib/persist-plugin';
import { reconcileFullList } from 'expo-app/lib/utils/reconcileFullList';
import type { PackTemplate, PackTemplateInStore } from '../types';

export const packTemplatesStore = observable<Record<string, PackTemplateInStore>>({});

const listPackTemplates = async (): Promise<PackTemplateInStore[] | null> => {
  const listedAt = Date.now();
  const { data, error } = await apiClient['pack-templates'].get();
  if (error) throw new Error(`Failed to list pack templates: ${error.value}`);
  const parsed = PackTemplateWithItemsSchema.array().parse(data);
  // safe-cast: Zod parse validates the shape; PackTemplateInStore extends the Zod-inferred type
  const remote = parsed as unknown as PackTemplateInStore[];
  return reconcileFullList({ store: packTemplatesStore, remote, listedAt });
};

const createPackTemplate = async (
  templateData: PackTemplate,
): Promise<PackTemplateInStore | null> => {
  const { data, error } = await apiClient['pack-templates'].post({
    id: templateData.id,
    name: templateData.name,
    category: templateData.category,
    ...(templateData.description !== undefined ? { description: templateData.description } : {}),
    ...(templateData.image ? { image: templateData.image } : {}),
    ...(templateData.tags !== undefined ? { tags: templateData.tags } : {}),
    ...(templateData.isAppTemplate !== undefined
      ? { isAppTemplate: templateData.isAppTemplate }
      : {}),
    localCreatedAt: templateData.localCreatedAt ?? new Date().toISOString(),
    localUpdatedAt: templateData.localUpdatedAt ?? new Date().toISOString(),
  });
  if (error) throw new Error(`Failed to create pack template: ${error.value}`);
  // safe-cast: Zod parse validates the shape; PackTemplateInStore extends the Zod-inferred type
  return PackTemplateSchema.parse(data) as unknown as PackTemplateInStore;
};

const updatePackTemplate = async ({
  id,
  ...data
}: Partial<PackTemplate>): Promise<PackTemplateInStore | null> => {
  // Server's UpdatePackTemplateRequestSchema requires `description`, `image`,
  // `tags` to be present (they're nullable). Forward what we have, defaulting
  // to null when the field is omitted from the partial update.
  const { data: result, error } = await apiClient['pack-templates']({
    templateId: String(id),
  }).put({
    ...(data.name !== undefined ? { name: data.name } : {}),
    description: data.description ?? null,
    ...(data.category !== undefined ? { category: data.category } : {}),
    image: data.image ?? null,
    tags: data.tags ?? null,
    ...(data.isAppTemplate !== undefined ? { isAppTemplate: data.isAppTemplate } : {}),
    ...(data.deleted !== undefined ? { deleted: data.deleted } : {}),
    ...(data.localUpdatedAt ? { localUpdatedAt: data.localUpdatedAt } : {}),
  });
  if (error) throw new Error(`Failed to update pack template: ${error.value}`);
  // safe-cast: Zod parse validates the shape; PackTemplateInStore extends the Zod-inferred type
  return PackTemplateSchema.parse(result) as unknown as PackTemplateInStore;
};

syncObservable(
  packTemplatesStore,
  syncedCrud({
    fieldUpdatedAt: 'updatedAt',
    fieldCreatedAt: 'createdAt',
    fieldDeleted: 'deleted',
    mode: 'merge',
    persist: {
      plugin: persistPlugin,
      retrySync: true,
      name: 'packTemplates',
    },
    waitFor: canSync,
    waitForSet: canSync,
    retry: {
      infinite: true,
      backoff: 'exponential',
      maxDelay: 30000,
    },
    list: listPackTemplates,
    create: createPackTemplate,
    update: updatePackTemplate,
    changesSince: 'last-sync',
    subscribe: ({ refresh }) => {
      const intervalId = setInterval(() => {
        refresh();
      }, 30000);
      return () => clearInterval(intervalId);
    },
  }),
);

export const packTemplatesSyncState = syncState(packTemplatesStore);
export type PackTemplatesStore = typeof packTemplatesStore;

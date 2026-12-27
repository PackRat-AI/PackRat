import { clientEnvs } from '@packrat/env/expo-client';
import { isRemoteUrl } from '@packrat/guards';
import type { GearItem } from '@packrat/schemas/gear';
import * as Sentry from '@sentry/react-native';
import ImageCacheManager from 'expo-app/lib/utils/ImageCacheManager';
import { useCallback } from 'react';
import { templateItemFromGear } from '../utils/templateItemFromGear';
import { useCreatePackTemplateItem } from './useCreatePackTemplateItem';

/**
 * Caches an uploaded gear photo under the template item's key, so it shows before the item has
 * synced and has an owner to build its URL from. Best effort: the item is added either way.
 */
async function cacheGearPhoto({ image, gear }: { image: string; gear: GearItem }) {
  if (isRemoteUrl(image)) return;
  const remoteUrl = `${clientEnvs.EXPO_PUBLIC_R2_PUBLIC_URL}/${gear.userId}-${image}`;
  try {
    await ImageCacheManager.cacheRemoteImage({ fileName: image, remoteUrl });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { feature: 'packTemplates', action: 'cacheGearImage' },
      extra: { gearItemId: gear.id },
    });
  }
}

/**
 * Copies owned gear into a template, quantity one, under its inventory category. A template
 * lists gear rather than linking to it, so the same gear can be added again. Photos are cached
 * before the items appear, so a row never renders before its photo is on the device.
 * Resolves to how many items were added.
 */
export function useAddGearToPackTemplate() {
  const createItem = useCreatePackTemplateItem();

  return useCallback(
    async ({ gear, packTemplateId }: { gear: readonly GearItem[]; packTemplateId: string }) => {
      Sentry.addBreadcrumb({
        category: 'packTemplates',
        message: 'Add gear to template',
        level: 'info',
        data: { packTemplateId, count: gear.length },
      });
      const items = gear.map((item) => ({ item, itemData: templateItemFromGear(item) }));
      await Promise.all(
        items.flatMap(({ item, itemData }) =>
          itemData.image ? [cacheGearPhoto({ image: itemData.image, gear: item })] : [],
        ),
      );
      for (const { itemData } of items) createItem({ packTemplateId, itemData });
      return items.length;
    },
    [createItem],
  );
}

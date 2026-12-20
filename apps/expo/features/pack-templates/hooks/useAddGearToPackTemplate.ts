import type { GearItem } from '@packrat/schemas/gear';
import * as Sentry from '@sentry/react-native';
import { gearImageUrl } from 'expo-app/features/gear/hooks/useAddGearToPack';
import ImageCacheManager from 'expo-app/lib/utils/ImageCacheManager';
import { useCallback } from 'react';
import { templateItemFromGear } from '../utils/templateItemFromGear';
import { useCreatePackTemplateItem } from './useCreatePackTemplateItem';

/**
 * Copies owned gear into a template, quantity one, under its inventory category. A template
 * lists gear rather than linking to it, so the same gear can be added again. An uploaded gear
 * photo is cached under the template item's key, so it shows before the item has synced.
 * Returns how many items were added.
 */
export function useAddGearToPackTemplate() {
  const createItem = useCreatePackTemplateItem();

  return useCallback(
    ({ gear, packTemplateId }: { gear: readonly GearItem[]; packTemplateId: string }) => {
      Sentry.addBreadcrumb({
        category: 'packTemplates',
        message: 'Add gear to template',
        level: 'info',
        data: { packTemplateId, count: gear.length },
      });
      for (const item of gear) {
        const itemData = templateItemFromGear(item);
        createItem({ packTemplateId, itemData });
        const remoteUrl = gearImageUrl(item);
        if (itemData.image && remoteUrl && itemData.image !== remoteUrl) {
          ImageCacheManager.cacheRemoteImage({ fileName: itemData.image, remoteUrl }).catch(
            (error: unknown) => {
              Sentry.captureException(error, {
                tags: { feature: 'packTemplates', action: 'cacheGearImage' },
                extra: { packTemplateId, gearItemId: item.id },
              });
            },
          );
        }
      }
      return gear.length;
    },
    [createItem],
  );
}

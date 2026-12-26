import { clientEnvs } from '@packrat/env/expo-client';
import { fromZod } from '@packrat/guards';
import { WeightUnitSchema } from '@packrat/schemas/constants';
import type { CatalogItemWithPackItemFields } from 'expo-app/features/catalog/types';
import type { SelectedImage } from 'expo-app/features/packs/hooks/useImagePicker';
import { uploadImage } from 'expo-app/features/packs/utils/uploadImage';
import { nanoid } from 'nanoid';
import { useCallback } from 'react';
import { publicObjectUrl } from '../utils/itemImage';
import { useSharedPackItemActions } from './useSharedPackItemActions';

/** Uploads a picked photo under my own key and returns the URL to store on a shared item. */
export async function uploadSharedItemPhoto(image: SelectedImage): Promise<string> {
  const extension = image.fileName.split('.').pop()?.toLowerCase() || 'jpg';
  const key = await uploadImage({ fileName: `${nanoid()}.${extension}`, uri: image.uri });
  if (!key) throw new Error('Photo upload returned no key');
  return publicObjectUrl({ baseUrl: clientEnvs.EXPO_PUBLIC_R2_PUBLIC_URL, key });
}

/** Adds catalog products (picked, or matched from a photo scan) to a pack shared with me. */
export function useAddCatalogItemsToSharedPack(packId: string) {
  const { createItem } = useSharedPackItemActions(packId);
  const { mutateAsync } = createItem;
  return useCallback(
    async (catalogItems: CatalogItemWithPackItemFields[]) => {
      for (const catalogItem of catalogItems) {
        await mutateAsync({
          name: catalogItem.name,
          description: catalogItem.description ?? undefined,
          weight: catalogItem.weight || 0,
          weightUnit: fromZod(WeightUnitSchema)(catalogItem.weightUnit) ?? 'g',
          quantity: catalogItem.quantity || 1,
          category: catalogItem.category || catalogItem.categories?.[0] || '',
          consumable: catalogItem.consumable || false,
          worn: catalogItem.worn || false,
          notes: catalogItem.notes || undefined,
          image: catalogItem.images?.[0] ?? null,
          catalogItemId: catalogItem.id,
        });
      }
    },
    [mutateAsync],
  );
}

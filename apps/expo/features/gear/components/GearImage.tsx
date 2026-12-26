import { clientEnvs } from '@packrat/env/expo-client';
import { isRemoteUrl } from '@packrat/guards';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import type { ImageProps } from 'react-native';

/**
 * A gear photo: a catalog or retailer URL as-is, or an uploaded photo by its object key, stored
 * the same way pack item photos are (`<userId>-<file>` in the public bucket).
 */
export function GearImage({
  image,
  userId,
  ...props
}: Omit<ImageProps, 'source'> & { image: string | null | undefined; userId: string }) {
  const uri = !image
    ? null
    : isRemoteUrl(image) || image.startsWith('file:')
      ? image
      : `${clientEnvs.EXPO_PUBLIC_R2_PUBLIC_URL}/${userId}-${image}`;
  return <CatalogItemImage imageUrl={uri} resizeMode="cover" {...props} />;
}

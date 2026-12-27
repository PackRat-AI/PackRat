import { isRemoteUrl } from '@packrat/guards';
import { Icon } from 'expo-app/components/Icon';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import { CachedImage } from 'expo-app/features/packs/components/CachedImage';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { buildImageUrl } from 'expo-app/lib/utils/buildImageUrl';
import { type ImageProps, View } from 'react-native';
import type { PackTemplateItem } from '../types';

interface PackTemplateItemImageProps extends Omit<ImageProps, 'source'> {
  item: PackTemplateItem;
}

export function PackTemplateItemImage({ item, ...imageProps }: PackTemplateItemImageProps) {
  const { colors } = useColorScheme();

  if (!item.image)
    return (
      <View
        className={`items-center justify-center bg-neutral-300 dark:bg-neutral-600 ${imageProps.className}`}
      >
        <Icon name="image" size={24} color={colors.grey} />
      </View>
    );

  // A catalog or retailer photo is a full URL. An uploaded photo is a file name, even on an item
  // linked to the catalog (gear whose catalog photo the user replaced).
  if (isRemoteUrl(item.image)) {
    return <CatalogItemImage imageUrl={item.image} {...imageProps} />;
  }

  const imageUrl = buildImageUrl(item);

  return <CachedImage imageObjectKey={item.image} imageRemoteUrl={imageUrl} {...imageProps} />;
}

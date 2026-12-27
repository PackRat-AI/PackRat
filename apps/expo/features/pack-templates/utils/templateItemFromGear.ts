import { isRemoteUrl } from '@packrat/guards';
import type { GearItem } from '@packrat/schemas/gear';
import type { PackTemplateItemInput } from '../types';

/**
 * A template item stores an uploaded photo as the bare file name and adds its owner's prefix
 * (`<userId>-<file>`) when it loads it. Gear may hold the file with that prefix already, so drop
 * it to avoid prefixing twice. Catalog and retailer URLs are kept as they are.
 */
export function templateImageFromGear(gear: Pick<GearItem, 'image' | 'userId'>): string | null {
  const { image, userId } = gear;
  if (!image) return null;
  if (isRemoteUrl(image) || !userId) return image;
  const prefix = `${userId}-`;
  return image.startsWith(prefix) ? image.slice(prefix.length) : image;
}

/**
 * Owned gear as a template item: quantity one, under its inventory category, neither worn nor
 * consumable (those are decided per pack). Matches what iOS adds from the inventory.
 */
export function templateItemFromGear(
  gear: Pick<
    GearItem,
    'name' | 'weight' | 'weightUnit' | 'category' | 'image' | 'userId' | 'catalogItemId'
  >,
): PackTemplateItemInput {
  return {
    name: gear.name,
    weight: gear.weight,
    weightUnit: gear.weightUnit,
    quantity: 1,
    category: gear.category ?? '',
    consumable: false,
    worn: false,
    image: templateImageFromGear(gear),
    catalogItemId: gear.catalogItemId ?? undefined,
  };
}

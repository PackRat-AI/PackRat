import { createDb } from '@packrat/api/db';
import { gearItems, packItems, shoppingListItems } from '@packrat/db/schema';
import { and, eq, ne } from 'drizzle-orm';

/**
 * Whether any row other than the given pack item still points at an R2 image
 * key. Duplicated packs, gear import, add-gear-to-pack, the gear-to-pack mirror
 * and shopping purchases all copy the same key between pack items, gear items
 * and shopping items, so an image is only safe to delete when none of them
 * reference it. Soft-deleted rows count too, since they can be restored.
 */
export async function isImageReferenced({
  image,
  exceptPackItemId,
}: {
  image: string;
  exceptPackItemId: string;
}): Promise<boolean> {
  const db = createDb();
  const packItem = await db
    .tag('images.referencedByPackItem')
    .select({ id: packItems.id })
    .from(packItems)
    .where(and(eq(packItems.image, image), ne(packItems.id, exceptPackItemId)))
    .limit(1);
  if (packItem.length > 0) return true;

  const gear = await db
    .tag('images.referencedByGear')
    .select({ id: gearItems.id })
    .from(gearItems)
    .where(eq(gearItems.image, image))
    .limit(1);
  if (gear.length > 0) return true;

  const shopping = await db
    .tag('images.referencedByShoppingItem')
    .select({ id: shoppingListItems.id })
    .from(shoppingListItems)
    .where(eq(shoppingListItems.image, image))
    .limit(1);
  return shopping.length > 0;
}

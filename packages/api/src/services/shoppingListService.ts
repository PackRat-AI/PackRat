import { createDb } from '@packrat/api/db';
import { ownsGear } from '@packrat/api/services/gearService';
import {
  gearItems,
  type NewGearItem,
  type NewShoppingListItem,
  packItems,
  type ShoppingListItem,
  shoppingListItems,
} from '@packrat/db/schema';
import type {
  CreateShoppingListItemBody,
  UpdateShoppingListItemBody,
} from '@packrat/schemas/shoppingList';
import { and, eq } from 'drizzle-orm';

// Gear the user still needs to buy. Ticking an item off creates the owned gear
// item it becomes; unticking removes it again. See docs/features/shopping-list.md.

export type PurchaseTransition = 'purchase' | 'unpurchase' | 'none';

/** Whether an update ticks the item off, unticks it, or leaves it alone. */
export function purchaseTransition({
  existing,
  body,
}: {
  existing: Pick<ShoppingListItem, 'purchasedAt'>;
  body: UpdateShoppingListItemBody;
}): PurchaseTransition {
  if (body.purchasedAt === undefined) return 'none';
  if (body.purchasedAt && !existing.purchasedAt) return 'purchase';
  if (body.purchasedAt === null && existing.purchasedAt) return 'unpurchase';
  return 'none';
}

/** The gear item a purchase creates, carrying the item's details and the
 * estimated price as the price paid. */
export function gearFromPurchase({
  item,
  userId,
  gearItemId,
  purchasedAt,
}: {
  item: ShoppingListItem;
  userId: string;
  gearItemId: string;
  purchasedAt: Date;
}): NewGearItem {
  return {
    id: gearItemId,
    userId,
    name: item.name,
    category: item.category,
    brand: item.brand,
    weight: item.weight ?? 0,
    weightUnit: item.weightUnit ?? 'g',
    quantity: item.quantity,
    image: item.image,
    purchasePrice: item.estimatedPrice,
    purchaseDate: purchasedAt,
    notes: item.notes,
    catalogItemId: item.catalogItemId,
    status: 'active',
  };
}

export function shoppingUpdateFields(
  body: UpdateShoppingListItemBody,
): Partial<NewShoppingListItem> {
  const update: Partial<NewShoppingListItem> = {};
  if (body.name !== undefined) update.name = body.name;
  if (body.category !== undefined) update.category = body.category;
  if (body.brand !== undefined) update.brand = body.brand;
  if (body.quantity !== undefined) update.quantity = body.quantity;
  if (body.weight !== undefined) update.weight = body.weight;
  if (body.weightUnit !== undefined) update.weightUnit = body.weightUnit;
  if (body.image !== undefined) update.image = body.image;
  if (body.estimatedPrice !== undefined) update.estimatedPrice = body.estimatedPrice;
  if (body.notes !== undefined) update.notes = body.notes;
  if (body.catalogItemId !== undefined) update.catalogItemId = body.catalogItemId;
  if (body.packId !== undefined) update.packId = body.packId;
  if (body.packItemId !== undefined) update.packItemId = body.packItemId;
  if (body.deleted !== undefined) update.deleted = body.deleted;
  return update;
}

export async function listShoppingItems(userId: string): Promise<ShoppingListItem[]> {
  const db = createDb();
  return db
    .tag('shopping.list')
    .select()
    .from(shoppingListItems)
    .where(and(eq(shoppingListItems.userId, userId), eq(shoppingListItems.deleted, false)));
}

export async function getShoppingItem({
  userId,
  id,
}: {
  userId: string;
  id: string;
}): Promise<ShoppingListItem | null> {
  const db = createDb();
  const [row] = await db
    .tag('shopping.get')
    .select()
    .from(shoppingListItems)
    .where(and(eq(shoppingListItems.id, id), eq(shoppingListItems.userId, userId)))
    .limit(1);
  return row ?? null;
}

export type CreateShoppingResult =
  | { ok: true; item: ShoppingListItem }
  | { ok: false; reason: 'conflict' };

/** Idempotent on the client-minted id, like gear and pack creates. */
export async function createShoppingItem({
  userId,
  body,
}: {
  userId: string;
  body: CreateShoppingListItemBody;
}): Promise<CreateShoppingResult> {
  const db = createDb();
  await db
    .tag('shopping.create')
    .insert(shoppingListItems)
    .values({
      id: body.id,
      userId,
      name: body.name,
      category: body.category ?? null,
      brand: body.brand ?? null,
      quantity: body.quantity ?? 1,
      weight: body.weight ?? null,
      weightUnit: body.weightUnit ?? null,
      image: body.image ?? null,
      estimatedPrice: body.estimatedPrice ?? null,
      notes: body.notes ?? null,
      catalogItemId: body.catalogItemId ?? null,
      packId: body.packId ?? null,
      packItemId: body.packItemId ?? null,
    })
    .onConflictDoNothing({ target: shoppingListItems.id });

  const item = await getShoppingItem({ userId, id: body.id });
  if (!item) return { ok: false, reason: 'conflict' };
  return { ok: true, item };
}

/**
 * Updates an item. Ticking it off creates its gear item (with the client's
 * `gearItemId` so an offline replay creates it once) and links the pack item it
 * was bought for; unticking soft-deletes that gear item and unlinks the pack.
 */
export async function updateShoppingItem({
  userId,
  id,
  body,
}: {
  userId: string;
  id: string;
  body: UpdateShoppingListItemBody;
}): Promise<ShoppingListItem | null> {
  const db = createDb();
  const existing = await getShoppingItem({ userId, id });
  if (!existing) return null;

  const update: Partial<NewShoppingListItem> = shoppingUpdateFields(body);
  const transition = purchaseTransition({ existing, body });

  if (transition === 'purchase' && body.purchasedAt) {
    const purchasedAt = new Date(body.purchasedAt);
    const merged = { ...existing, ...update };
    const insertGear = (gearItemId: string) =>
      db
        .tag('shopping.purchase.gear')
        .insert(gearItems)
        .values(gearFromPurchase({ item: merged, userId, gearItemId, purchasedAt }))
        .onConflictDoNothing({ target: gearItems.id });
    let gearItemId = body.gearItemId ?? crypto.randomUUID();
    await insertGear(gearItemId);
    // The client's id makes an offline replay create the gear once. If that id
    // is already someone else's gear, mint a fresh one rather than link to it.
    if (!(await ownsGear({ userId, gearItemId }))) {
      gearItemId = crypto.randomUUID();
      await insertGear(gearItemId);
    }
    if (merged.packItemId) {
      await db
        .tag('shopping.purchase.link')
        .update(packItems)
        .set({ gearItemId, updatedAt: new Date() })
        .where(and(eq(packItems.id, merged.packItemId), eq(packItems.userId, userId)));
    }
    update.purchasedAt = purchasedAt;
    update.gearItemId = gearItemId;
  } else if (transition === 'unpurchase') {
    if (existing.gearItemId) {
      await db
        .tag('shopping.unpurchase.gear')
        .update(gearItems)
        .set({ deleted: true, updatedAt: new Date() })
        .where(and(eq(gearItems.id, existing.gearItemId), eq(gearItems.userId, userId)));
      await db
        .tag('shopping.unpurchase.unlink')
        .update(packItems)
        .set({ gearItemId: null, updatedAt: new Date() })
        .where(and(eq(packItems.gearItemId, existing.gearItemId), eq(packItems.userId, userId)));
    }
    update.purchasedAt = null;
    update.gearItemId = null;
  }

  await db
    .tag('shopping.update')
    .update(shoppingListItems)
    .set({ ...update, updatedAt: new Date() })
    .where(and(eq(shoppingListItems.id, id), eq(shoppingListItems.userId, userId)));

  return getShoppingItem({ userId, id });
}

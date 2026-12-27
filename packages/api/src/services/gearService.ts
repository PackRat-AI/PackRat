import { createDb } from '@packrat/api/db';
import { recordPackChange } from '@packrat/api/services/sharedPacks/access';
import type { WeightUnit } from '@packrat/constants';
import { type GearItem, gearItems, type NewGearItem, packItems, packs } from '@packrat/db/schema';
import type { CreateGearItemBody, UpdateGearItemBody } from '@packrat/schemas/gear';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createRegExp, global as globalFlag, oneOrMore, whitespace } from 'magic-regexp';

const WHITESPACE_RUN = createRegExp(oneOrMore(whitespace), [globalFlag]);

// The user's owned gear. Pack items link to a gear item through
// `pack_items.gear_item_id`; see docs/features/gear-inventory.md.

export type GearItemWithPacks = GearItem & { packIds: string[] };

/** The pack-item columns the import reads. */
export type PackItemForGearImport = {
  id: string;
  name: string;
  category: string | null;
  weight: number;
  weightUnit: WeightUnit;
  quantity: number;
  image: string | null;
  catalogItemId: number | null;
};

export type GearForImportMatch = Pick<GearItem, 'id' | 'name' | 'catalogItemId'>;

export type GearImportPlan = {
  creates: NewGearItem[];
  links: { packItemId: string; gearItemId: string }[];
};

/** Identity used to merge the same gear across packs: the catalog product when
 * there is one, the case- and space-insensitive name otherwise. */
export function gearMatchKey(item: { name: string; catalogItemId: number | null }): string {
  if (item.catalogItemId != null) return `catalog:${item.catalogItemId}`;
  return `name:${item.name.trim().toLowerCase().replace(WHITESPACE_RUN, ' ')}`;
}

/**
 * Works out which gear items to create and which pack items to link so every
 * unlinked pack item points at exactly one owned gear item. Pure, so the merge
 * rules are testable without a database.
 *
 * The same product in several packs becomes one gear item; its quantity is the
 * most any single pack carries, since packs share the same physical gear.
 */
export function planGearImport({
  userId,
  packItems: items,
  existingGear,
  newId,
}: {
  userId: string;
  packItems: PackItemForGearImport[];
  existingGear: GearForImportMatch[];
  newId: () => string;
}): GearImportPlan {
  const byKey = new Map<string, string>();
  for (const gear of existingGear) {
    const key = gearMatchKey(gear);
    if (!byKey.has(key)) byKey.set(key, gear.id);
  }

  const creates = new Map<string, NewGearItem>();
  const links: GearImportPlan['links'] = [];

  for (const item of items) {
    const key = gearMatchKey(item);
    let gearItemId = byKey.get(key);
    if (!gearItemId) {
      gearItemId = newId();
      byKey.set(key, gearItemId);
      creates.set(gearItemId, {
        id: gearItemId,
        userId,
        name: item.name.trim(),
        category: item.category,
        weight: item.weight,
        weightUnit: item.weightUnit,
        quantity: Math.max(1, item.quantity),
        image: item.image,
        catalogItemId: item.catalogItemId,
        status: 'active',
      });
    } else {
      const pending = creates.get(gearItemId);
      if (pending) pending.quantity = Math.max(pending.quantity ?? 1, item.quantity);
    }
    links.push({ packItemId: item.id, gearItemId });
  }

  return { creates: [...creates.values()], links };
}

/** Fields of a gear item that every pack carrying it mirrors. Category is not
 * one: it is the group the item sits under in each pack. */
export function packItemMirrorFields(
  body: UpdateGearItemBody,
): Partial<Pick<typeof packItems.$inferInsert, 'name' | 'weight' | 'weightUnit' | 'image'>> {
  const fields: Partial<
    Pick<typeof packItems.$inferInsert, 'name' | 'weight' | 'weightUnit' | 'image'>
  > = {};
  if (body.name !== undefined) fields.name = body.name;
  if (body.weight !== undefined) fields.weight = body.weight;
  if (body.weightUnit !== undefined) fields.weightUnit = body.weightUnit;
  if (body.image !== undefined) fields.image = body.image;
  return fields;
}

export function gearUpdateFields(body: UpdateGearItemBody): Partial<NewGearItem> {
  const update: Partial<NewGearItem> = {};
  if (body.name !== undefined) update.name = body.name;
  if (body.category !== undefined) update.category = body.category;
  if (body.brand !== undefined) update.brand = body.brand;
  if (body.weight !== undefined) update.weight = body.weight;
  if (body.weightUnit !== undefined) update.weightUnit = body.weightUnit;
  if (body.quantity !== undefined) update.quantity = body.quantity;
  if (body.image !== undefined) update.image = body.image;
  if (body.purchasePrice !== undefined) update.purchasePrice = body.purchasePrice;
  if (body.purchaseDate !== undefined)
    update.purchaseDate = body.purchaseDate ? new Date(body.purchaseDate) : null;
  if (body.notes !== undefined) update.notes = body.notes;
  if (body.status !== undefined) update.status = body.status;
  if (body.catalogItemId !== undefined) update.catalogItemId = body.catalogItemId;
  if (body.deleted !== undefined) update.deleted = body.deleted;
  return update;
}

/** Pack ids per gear item, counting only live pack items in live packs the user
 * owns. Packs shared with the user belong to their owner's inventory. */
async function packIdsByGear(userId: string): Promise<Map<string, string[]>> {
  const db = createDb();
  const rows = await db
    .tag('gear.packLinks')
    .select({ gearItemId: packItems.gearItemId, packId: packItems.packId })
    .from(packItems)
    .innerJoin(packs, eq(packs.id, packItems.packId))
    .where(and(eq(packs.userId, userId), eq(packItems.deleted, false), eq(packs.deleted, false)));
  const map = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.gearItemId) continue;
    const list = map.get(row.gearItemId) ?? [];
    if (!list.includes(row.packId)) list.push(row.packId);
    map.set(row.gearItemId, list);
  }
  return map;
}

/**
 * Links every unlinked pack item in the user's own packs to owned gear,
 * creating gear as needed. Runs in one transaction under a per-user advisory
 * lock, so two overlapping first opens cannot both import the same pack items:
 * the second waits, then finds them already linked.
 */
export async function importGearFromPacks(
  userId: string,
): Promise<{ created: number; linked: number }> {
  const db = createDb();
  // Queries inside the transaction are untagged; `.tag()` lives on the outer client.
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`gear-import:${userId}`}))`);

    const unlinked = await tx
      .select({
        id: packItems.id,
        name: packItems.name,
        category: packItems.category,
        weight: packItems.weight,
        weightUnit: packItems.weightUnit,
        quantity: packItems.quantity,
        image: packItems.image,
        catalogItemId: packItems.catalogItemId,
      })
      .from(packItems)
      .innerJoin(packs, eq(packs.id, packItems.packId))
      .where(
        and(
          eq(packs.userId, userId),
          eq(packItems.deleted, false),
          eq(packs.deleted, false),
          isNull(packItems.gearItemId),
        ),
      );
    if (unlinked.length === 0) return { created: 0, linked: 0 };

    const existingGear = await tx
      .select({ id: gearItems.id, name: gearItems.name, catalogItemId: gearItems.catalogItemId })
      .from(gearItems)
      .where(and(eq(gearItems.userId, userId), eq(gearItems.deleted, false)));

    const plan = planGearImport({
      userId,
      packItems: unlinked,
      existingGear,
      newId: () => crypto.randomUUID(),
    });

    if (plan.creates.length > 0) {
      await tx.insert(gearItems).values(plan.creates);
    }
    const idsByGear = new Map<string, string[]>();
    for (const link of plan.links) {
      idsByGear.set(link.gearItemId, [...(idsByGear.get(link.gearItemId) ?? []), link.packItemId]);
    }
    for (const [gearItemId, packItemIds] of idsByGear) {
      await tx
        .update(packItems)
        .set({ gearItemId })
        .where(and(inArray(packItems.id, packItemIds), isNull(packItems.gearItemId)));
    }
    return { created: plan.creates.length, linked: plan.links.length };
  });
}

/** Whether a gear item exists and belongs to the user. Guards every write that
 * links a pack item or purchase to a client-supplied gear id. */
export async function ownsGear({
  userId,
  gearItemId,
}: {
  userId: string;
  gearItemId: string;
}): Promise<boolean> {
  const db = createDb();
  const [row] = await db
    .tag('gear.owns')
    .select({ id: gearItems.id })
    .from(gearItems)
    .where(and(eq(gearItems.id, gearItemId), eq(gearItems.userId, userId)))
    .limit(1);
  return row !== undefined;
}

/**
 * The user's gear, not deleted. The first time a user with packs opens the
 * inventory (no gear row has ever existed for them, deleted or not), it is
 * filled from their packs.
 */
export async function listGear(userId: string): Promise<GearItemWithPacks[]> {
  const db = createDb();
  const anyGear = await db
    .tag('gear.anyRow')
    .select({ id: gearItems.id })
    .from(gearItems)
    .where(eq(gearItems.userId, userId))
    .limit(1);
  if (anyGear.length === 0) await importGearFromPacks(userId);

  const rows = await db
    .tag('gear.list')
    .select()
    .from(gearItems)
    .where(and(eq(gearItems.userId, userId), eq(gearItems.deleted, false)));
  const links = await packIdsByGear(userId);
  return rows.map((row) => ({ ...row, packIds: links.get(row.id) ?? [] }));
}

export async function getGear({
  userId,
  id,
}: {
  userId: string;
  id: string;
}): Promise<GearItemWithPacks | null> {
  const db = createDb();
  const [row] = await db
    .tag('gear.get')
    .select()
    .from(gearItems)
    .where(and(eq(gearItems.id, id), eq(gearItems.userId, userId)))
    .limit(1);
  if (!row) return null;
  const links = await packIdsByGear(userId);
  return { ...row, packIds: links.get(row.id) ?? [] };
}

export type CreateGearResult =
  | { ok: true; item: GearItemWithPacks }
  | { ok: false; reason: 'conflict' };

/** Idempotent on the client-minted id: a replayed create returns the caller's
 * existing row; an id owned by someone else is a conflict. */
export async function createGear({
  userId,
  body,
}: {
  userId: string;
  body: CreateGearItemBody;
}): Promise<CreateGearResult> {
  const db = createDb();
  await db
    .tag('gear.create')
    .insert(gearItems)
    .values({
      id: body.id,
      userId,
      name: body.name,
      category: body.category ?? null,
      brand: body.brand ?? null,
      weight: body.weight,
      weightUnit: body.weightUnit,
      quantity: body.quantity ?? 1,
      image: body.image ?? null,
      purchasePrice: body.purchasePrice ?? null,
      purchaseDate: body.purchaseDate ? new Date(body.purchaseDate) : null,
      notes: body.notes ?? null,
      status: body.status ?? 'active',
      catalogItemId: body.catalogItemId ?? null,
    })
    .onConflictDoNothing({ target: gearItems.id });

  const item = await getGear({ userId, id: body.id });
  if (!item) return { ok: false, reason: 'conflict' };
  return { ok: true, item };
}

/** Updates a gear item and mirrors name, weight and photo onto every pack item
 * that carries it. */
export async function updateGear({
  userId,
  id,
  body,
}: {
  userId: string;
  id: string;
  body: UpdateGearItemBody;
}): Promise<GearItemWithPacks | null> {
  const db = createDb();
  const existing = await getGear({ userId, id });
  if (!existing) return null;
  await db
    .tag('gear.update')
    .update(gearItems)
    .set({ ...gearUpdateFields(body), updatedAt: new Date() })
    .where(and(eq(gearItems.id, id), eq(gearItems.userId, userId)));

  const mirror = packItemMirrorFields(body);
  if (Object.keys(mirror).length > 0) {
    // Only the user's own packs mirror their gear. A pack shared with them is
    // its owner's, so editing their gear never rewrites someone else's pack.
    const carrying = and(
      eq(packItems.gearItemId, id),
      inArray(
        packItems.packId,
        db.select({ id: packs.id }).from(packs).where(eq(packs.userId, userId)),
      ),
    );
    const touched = await db
      .tag('gear.update.mirrorPacks')
      .selectDistinct({ packId: packItems.packId })
      .from(packItems)
      .where(carrying);
    await db
      .tag('gear.update.mirror')
      .update(packItems)
      .set({ ...mirror, updatedAt: new Date() })
      .where(carrying);
    for (const { packId } of touched) {
      await recordPackChange({ packId, userId });
    }
  }
  return getGear({ userId, id });
}

/**
 * Shared pack links (`packratai.com/packs/{id}`). Anyone with the link may see
 * a public pack without signing in, so this reads only what the web page shows
 * and nothing that identifies the owner. A private or deleted pack reads as
 * missing, which is how a link stops working when its pack goes private.
 */
import { createDb } from '@packrat/api/db';
import { packItems, packs } from '@packrat/db/schema';
import type { PublicPack, PublicPackCategory, PublicPackItem } from '@packrat/schemas/packs';
import { normalize, parseWeightUnit } from '@packrat/units';
import { and, asc, eq } from 'drizzle-orm';

type PackRow = Pick<PublicPack, 'id' | 'name' | 'description' | 'category'>;
type ItemRow = PublicPackItem & { category: string | null };

const itemGrams = (item: Pick<PublicPackItem, 'weight' | 'weightUnit' | 'quantity'>): number =>
  normalize({ weight: item.weight, unit: parseWeightUnit({ value: item.weightUnit }) }) *
  item.quantity;

const round = (grams: number): number => Math.round(grams);

/** Groups items by category, heaviest category and heaviest item first, and totals the pack. */
export function toPublicPack({ pack, items }: { pack: PackRow; items: ItemRow[] }): PublicPack {
  let totalGrams = 0;
  let baseGrams = 0;
  let wornGrams = 0;
  let consumableGrams = 0;
  let itemCount = 0;
  const groups = new Map<
    string | null,
    { grams: number; items: { item: PublicPackItem; grams: number }[] }
  >();

  for (const { category, ...item } of items) {
    const grams = itemGrams(item);
    totalGrams += grams;
    itemCount += item.quantity;
    if (item.worn) wornGrams += grams;
    if (item.consumable) consumableGrams += grams;
    if (!item.worn && !item.consumable) baseGrams += grams;

    const key = category?.trim() || null;
    const group = groups.get(key) ?? { grams: 0, items: [] };
    group.grams += grams;
    group.items.push({ item, grams });
    groups.set(key, group);
  }

  const categories: PublicPackCategory[] = [...groups.entries()]
    // Uncategorised items go last, whatever they weigh.
    .sort(([aName, a], [bName, b]) =>
      aName === null ? 1 : bName === null ? -1 : b.grams - a.grams,
    )
    .map(([name, group]) => ({
      name,
      totalGrams: round(group.grams),
      items: group.items.sort((a, b) => b.grams - a.grams).map(({ item }) => item),
    }));

  return {
    id: pack.id,
    name: pack.name,
    description: pack.description?.trim() || null,
    category: pack.category,
    itemCount,
    totalGrams: round(totalGrams),
    baseGrams: round(baseGrams),
    wornGrams: round(wornGrams),
    consumableGrams: round(consumableGrams),
    categories,
  };
}

/** The public pack with this id, or `null` when it is missing, private or deleted. */
export async function getPublicPack({ packId }: { packId: string }): Promise<PublicPack | null> {
  const db = createDb();
  const [pack] = await db
    .tag('packs.getPublic')
    .select({
      id: packs.id,
      name: packs.name,
      description: packs.description,
      category: packs.category,
    })
    .from(packs)
    .where(and(eq(packs.id, packId), eq(packs.isPublic, true), eq(packs.deleted, false)))
    .limit(1);
  if (!pack) return null;

  const items = await db
    .tag('packs.getPublicItems')
    .select({
      name: packItems.name,
      weight: packItems.weight,
      weightUnit: packItems.weightUnit,
      quantity: packItems.quantity,
      worn: packItems.worn,
      consumable: packItems.consumable,
      category: packItems.category,
    })
    .from(packItems)
    .where(and(eq(packItems.packId, pack.id), eq(packItems.deleted, false)))
    .orderBy(asc(packItems.createdAt));

  return toPublicPack({ pack, items });
}

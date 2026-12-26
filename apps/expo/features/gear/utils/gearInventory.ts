/**
 * Pure list logic for Gear Inventory: search, filter, sort, group, totals and the optimistic
 * cache edits the hooks apply before the server answers. No React, no network — covered by
 * `__tests__/gearInventory.test.ts`.
 */

import type { GearItem } from '@packrat/schemas/gear';
import { normalize } from '@packrat/units';

export const GEAR_SORTS = Object.freeze([
  'name',
  'weight',
  'category',
  'brand',
  'dateAdded',
] as const);
export type GearSort = (typeof GEAR_SORTS)[number];

export interface GearFilter {
  query: string;
  /** Categories to keep. Empty keeps every category. Matched against `categoryKey`. */
  categories: readonly string[];
  /** On: only retired gear. Off: retired gear is hidden. */
  retired: boolean;
}

/** Stable key for an item's category; uncategorized gear groups under the empty string. */
export function categoryKey(category: string | null | undefined): string {
  return category?.trim() ?? '';
}

/** Weight of one row in grams, quantity included. */
export function gearRowGrams(item: Pick<GearItem, 'weight' | 'weightUnit' | 'quantity'>): number {
  return normalize({ weight: item.weight, unit: item.weightUnit }) * item.quantity;
}

export function matchesGearQuery({
  item,
  query,
}: {
  item: Pick<GearItem, 'name' | 'brand' | 'category' | 'notes'>;
  query: string;
}): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.name, item.brand, item.category, item.notes].some((field) =>
    field?.toLowerCase().includes(q),
  );
}

export function filterGear<T extends GearItem>({
  items,
  filter,
}: {
  items: readonly T[];
  filter: GearFilter;
}): T[] {
  return items.filter(
    (item) =>
      !item.deleted &&
      (filter.retired ? item.status === 'retired' : item.status !== 'retired') &&
      (filter.categories.length === 0 || filter.categories.includes(categoryKey(item.category))) &&
      matchesGearQuery({ item, query: filter.query }),
  );
}

const byText = ({ a, b }: { a: string | null; b: string | null }) => {
  // Blank values sort last whatever the direction of the rest.
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
};

export function sortGear<T extends GearItem>({
  items,
  sort,
}: {
  items: readonly T[];
  sort: GearSort;
}): T[] {
  const sorted = [...items];
  const byName = ({ a, b }: { a: T; b: T }) => byText({ a: a.name, b: b.name });
  switch (sort) {
    case 'name':
      return sorted.sort((a, b) => byName({ a, b }));
    case 'weight':
      // Heaviest first: the question a weight sort answers is "what is costing me grams?".
      return sorted.sort((a, b) => gearRowGrams(b) - gearRowGrams(a) || byName({ a, b }));
    case 'category':
      return sorted.sort((a, b) => byText({ a: a.category, b: b.category }) || byName({ a, b }));
    case 'brand':
      return sorted.sort((a, b) => byText({ a: a.brand, b: b.brand }) || byName({ a, b }));
    case 'dateAdded':
      return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || byName({ a, b }));
  }
}

export interface GearSection<T> {
  /** `categoryKey` of the group; empty for uncategorized. */
  key: string;
  data: T[];
  count: number;
  grams: number;
}

/**
 * Groups already-sorted items by category, keeping their order inside each group. Groups are
 * alphabetical with uncategorized gear last.
 */
export function groupGearByCategory<T extends GearItem>(items: readonly T[]): GearSection<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = categoryKey(item.category);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => byText({ a: a || null, b: b || null }))
    .map(([key, data]) => ({
      key,
      data,
      count: data.length,
      grams: data.reduce((sum, item) => sum + gearRowGrams(item), 0),
    }));
}

export function gearTotals(items: readonly GearItem[]): { count: number; grams: number } {
  return {
    count: items.length,
    grams: items.reduce((sum, item) => sum + gearRowGrams(item), 0),
  };
}

/** Distinct categories in use, alphabetical, uncategorized excluded. */
export function gearCategories(items: readonly Pick<GearItem, 'category'>[]): string[] {
  const set = new Set<string>();
  for (const item of items) {
    const key = categoryKey(item.category);
    if (key) set.add(key);
  }
  return [...set].sort((a, b) => byText({ a, b }));
}

/** The owned (not deleted) inventory item for a catalog product, if there is one. */
export function findGearForCatalogItem<T extends GearItem>({
  items,
  catalogItemId,
}: {
  items: readonly T[] | undefined;
  catalogItemId: number | null | undefined;
}): T | undefined {
  if (catalogItemId == null || !items) return undefined;
  return items.find((item) => !item.deleted && item.catalogItemId === catalogItemId);
}

/**
 * Whether a gear item is already in a pack: the server's link list, or a local pack item that
 * points at it and has not reached the server yet.
 */
export function isGearInPack({
  gear,
  packId,
  packItems,
}: {
  gear: Pick<GearItem, 'id' | 'packIds'>;
  packId: string;
  packItems: readonly { packId: string; gearItemId?: string | null; deleted: boolean }[];
}): boolean {
  return (
    gear.packIds.includes(packId) ||
    packItems.some((item) => !item.deleted && item.packId === packId && item.gearItemId === gear.id)
  );
}

// ── Optimistic cache edits ────────────────────────────────────────────────────────────────────

export function upsertGear({
  items,
  item,
}: {
  items: readonly GearItem[] | undefined;
  item: GearItem;
}): GearItem[] {
  const list = items ?? [];
  return list.some((existing) => existing.id === item.id)
    ? list.map((existing) => (existing.id === item.id ? item : existing))
    : [...list, item];
}

export function patchGear({
  items,
  ids,
  patch,
}: {
  items: readonly GearItem[] | undefined;
  ids: readonly string[];
  patch: Partial<GearItem>;
}): GearItem[] {
  return (items ?? []).map((item) => (ids.includes(item.id) ? { ...item, ...patch } : item));
}

export function removeGear({
  items,
  ids,
}: {
  items: readonly GearItem[] | undefined;
  ids: readonly string[];
}) {
  return (items ?? []).filter((item) => !ids.includes(item.id));
}

/** Records locally that a gear item joined a pack, so "In N packs" updates before a refetch. */
export function linkGearToPack({
  items,
  gearIds,
  packId,
}: {
  items: readonly GearItem[] | undefined;
  gearIds: readonly string[];
  packId: string;
}): GearItem[] {
  return (items ?? []).map((item) =>
    gearIds.includes(item.id) && !item.packIds.includes(packId)
      ? { ...item, packIds: [...item.packIds, packId] }
      : item,
  );
}

/** A full `GearItem` from the fields a create sends, for the optimistic row. */
export function buildOptimisticGear({
  id,
  userId,
  now,
  fields,
}: {
  id: string;
  userId: string;
  now: string;
  fields: Partial<Omit<GearItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> &
    Pick<GearItem, 'name' | 'weight' | 'weightUnit'>;
}): GearItem {
  return {
    category: null,
    brand: null,
    quantity: 1,
    image: null,
    purchasePrice: null,
    purchaseDate: null,
    notes: null,
    status: 'active',
    catalogItemId: null,
    deleted: false,
    packIds: [],
    ...fields,
    id,
    userId,
    createdAt: now,
    updatedAt: now,
  };
}

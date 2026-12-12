/**
 * Pure list logic for the Shopping List: split to-buy from purchased, search, sort, group,
 * estimated total, and optimistic cache edits. Covered by `__tests__/shoppingList.test.ts`.
 */

import type { ShoppingListItem } from '@packrat/schemas/shoppingList';

export const SHOPPING_SORTS = Object.freeze(['category', 'price', 'name', 'dateAdded'] as const);
export type ShoppingSort = (typeof SHOPPING_SORTS)[number];

export function matchesShoppingQuery({
  item,
  query,
}: {
  item: Pick<ShoppingListItem, 'name' | 'brand' | 'notes'>;
  query: string;
}): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.name, item.brand, item.notes].some((field) => field?.toLowerCase().includes(q));
}

/** Live items split into what is still to buy and what was bought, newest purchase first. */
export function splitShoppingList<T extends ShoppingListItem>(
  items: readonly T[] | undefined,
): { toBuy: T[]; purchased: T[] } {
  const live = (items ?? []).filter((item) => !item.deleted);
  return {
    toBuy: live.filter((item) => !item.purchasedAt),
    purchased: live
      .filter((item) => !!item.purchasedAt)
      .sort((a, b) => (b.purchasedAt ?? '').localeCompare(a.purchasedAt ?? '')),
  };
}

const byText = ({ a, b }: { a: string | null; b: string | null }) => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
};

/** Estimated cost of one row, quantity included; null when there is no price. */
export function rowCost(item: Pick<ShoppingListItem, 'estimatedPrice' | 'quantity'>) {
  return item.estimatedPrice == null ? null : item.estimatedPrice * item.quantity;
}

export function sortShoppingItems<T extends ShoppingListItem>({
  items,
  sort,
}: {
  items: readonly T[];
  sort: ShoppingSort;
}): T[] {
  const sorted = [...items];
  const byName = ({ a, b }: { a: T; b: T }) => byText({ a: a.name, b: b.name });
  switch (sort) {
    case 'category':
      return sorted.sort((a, b) => byText({ a: a.category, b: b.category }) || byName({ a, b }));
    case 'price':
      // Cheapest first, unpriced items last.
      return sorted.sort((a, b) => {
        const ca = rowCost(a);
        const cb = rowCost(b);
        if (ca == null && cb == null) return byName({ a, b });
        if (ca == null) return 1;
        if (cb == null) return -1;
        return ca - cb || byName({ a, b });
      });
    case 'name':
      return sorted.sort((a, b) => byName({ a, b }));
    case 'dateAdded':
      return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || byName({ a, b }));
  }
}

export interface ShoppingSection<T> {
  /** Trimmed category; empty for uncategorized. */
  key: string;
  data: T[];
}

/** Groups already-sorted items by category, alphabetical, uncategorized last. */
export function groupShoppingByCategory<T extends ShoppingListItem>(
  items: readonly T[],
): ShoppingSection<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.category?.trim() ?? '';
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => byText({ a: a || null, b: b || null }))
    .map(([key, data]) => ({ key, data }));
}

/** Estimated cost of everything still to buy. Unpriced items add nothing. */
export function estimatedTotal(items: readonly ShoppingListItem[]): number {
  return items.reduce((sum, item) => sum + (rowCost(item) ?? 0), 0);
}

/** The live, not-yet-bought entry for a catalog product, if it is on the list. */
export function findShoppingItemForCatalog<T extends ShoppingListItem>({
  items,
  catalogItemId,
}: {
  items: readonly T[] | undefined;
  catalogItemId: number | null | undefined;
}): T | undefined {
  if (catalogItemId == null || !items) return undefined;
  return items.find(
    (item) => !item.deleted && !item.purchasedAt && item.catalogItemId === catalogItemId,
  );
}

/** Count of items still to buy, for the dashboard tile. */
export function toBuyCount(items: readonly ShoppingListItem[] | undefined): number {
  return splitShoppingList(items).toBuy.length;
}

// ── Optimistic cache edits ────────────────────────────────────────────────────────────────────

export function upsertShoppingItem({
  items,
  item,
}: {
  items: readonly ShoppingListItem[] | undefined;
  item: ShoppingListItem;
}): ShoppingListItem[] {
  const list = items ?? [];
  return list.some((existing) => existing.id === item.id)
    ? list.map((existing) => (existing.id === item.id ? item : existing))
    : [...list, item];
}

export function patchShoppingItems({
  items,
  ids,
  patch,
}: {
  items: readonly ShoppingListItem[] | undefined;
  ids: readonly string[];
  patch: Partial<ShoppingListItem>;
}): ShoppingListItem[] {
  return (items ?? []).map((item) => (ids.includes(item.id) ? { ...item, ...patch } : item));
}

export function removeShoppingItems({
  items,
  ids,
}: {
  items: readonly ShoppingListItem[] | undefined;
  ids: readonly string[];
}): ShoppingListItem[] {
  return (items ?? []).filter((item) => !ids.includes(item.id));
}

export function buildOptimisticShoppingItem({
  id,
  userId,
  now,
  fields,
}: {
  id: string;
  userId: string;
  now: string;
  fields: Partial<Omit<ShoppingListItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> &
    Pick<ShoppingListItem, 'name'>;
}): ShoppingListItem {
  return {
    category: null,
    brand: null,
    quantity: 1,
    weight: null,
    weightUnit: null,
    image: null,
    estimatedPrice: null,
    notes: null,
    catalogItemId: null,
    packId: null,
    packItemId: null,
    purchasedAt: null,
    gearItemId: null,
    deleted: false,
    ...fields,
    id,
    userId,
    createdAt: now,
    updatedAt: now,
  };
}

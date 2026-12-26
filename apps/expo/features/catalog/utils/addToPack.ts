/**
 * Pure helpers for adding a catalog product to a pack: which packs already hold it, the existing
 * entry an "Add Another" would bump, the category suggestions, and the pack picker's order.
 * Covered by `__tests__/addToPack.test.ts`.
 */

import { isNumber } from '@packrat/guards';

/** Keeps only the characters in `allowed`, in order. Used to sanitise typed numbers. */
export function keepChars({ value, allowed }: { value: string; allowed: string }): string {
  let out = '';
  for (const char of value) if (allowed.includes(char)) out += char;
  return out;
}

/** A typed weight or price: digits and a decimal separator only. */
export function decimalInput(value: string): string {
  return keepChars({ value, allowed: '0123456789.,' });
}

interface PackItemLike {
  id: string;
  packId: string;
  catalogItemId?: number | null;
  category?: string | null;
  deleted: boolean;
}

/** Ids of packs with a live entry for this product. */
export function packsHoldingCatalogItem({
  packItems,
  catalogItemId,
}: {
  packItems: readonly PackItemLike[];
  catalogItemId: number | null | undefined;
}): Set<string> {
  const ids = new Set<string>();
  if (catalogItemId == null) return ids;
  for (const item of packItems) {
    if (!item.deleted && item.catalogItemId === catalogItemId) ids.add(item.packId);
  }
  return ids;
}

/** The pack's existing live entry for this product, which "Add Another" raises the quantity of. */
export function findDuplicatePackItem<T extends PackItemLike>({
  packItems,
  packId,
  catalogItemId,
}: {
  packItems: readonly T[];
  packId: string;
  catalogItemId: number | null | undefined;
}): T | undefined {
  if (catalogItemId == null) return undefined;
  return packItems.find(
    (item) => !item.deleted && item.packId === packId && item.catalogItemId === catalogItemId,
  );
}

/**
 * Category suggestions: the catalog's own categories first, then the groups this pack already
 * uses. Case-insensitive de-dupe, first spelling wins, blanks dropped.
 */
export function categorySuggestions({
  catalogCategories,
  packItems,
  packId,
  limit = 8,
}: {
  catalogCategories: readonly string[] | null | undefined;
  packItems: readonly PackItemLike[];
  packId: string;
  limit?: number;
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (value: string | null | undefined) => {
    const trimmed = value?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };
  for (const category of catalogCategories ?? []) push(category);
  for (const item of packItems) {
    if (!item.deleted && item.packId === packId) push(item.category);
  }
  return out.slice(0, limit);
}

/** The category the details step starts with: the catalog's primary category, if any. */
export function defaultCategory(catalogCategories: readonly string[] | null | undefined): string {
  return catalogCategories?.[0]?.trim() ?? '';
}

interface PackLike {
  id: string;
  name: string;
  localUpdatedAt?: string;
  updatedAt?: Date | string;
  createdAt?: Date | string;
}

const stamp = (pack: PackLike): string => {
  const raw = pack.localUpdatedAt ?? pack.updatedAt ?? pack.createdAt;
  if (!raw) return '';
  return raw instanceof Date ? raw.toISOString() : raw;
};

/** Most recently edited first, then by name; filtered by a case-insensitive name search. */
export function orderPacksForPicker<T extends PackLike>({
  packs,
  query = '',
}: {
  packs: readonly T[];
  query?: string;
}): T[] {
  const q = query.trim().toLowerCase();
  return packs
    .filter((pack) => !q || pack.name.toLowerCase().includes(q))
    .sort(
      (a, b) =>
        stamp(b).localeCompare(stamp(a)) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
}

/** Quantity typed into the stepper: digits only, never below one, capped at 999. */
export function clampQuantity(value: number | string): number {
  const n = isNumber(value)
    ? value
    : Number.parseInt(keepChars({ value, allowed: '0123456789' }), 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.floor(n), 999);
}

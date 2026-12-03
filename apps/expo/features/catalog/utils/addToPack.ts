/**
 * Pure helpers for adding a catalog product to a pack: which packs already hold it, the existing
 * entry an "Add Another" would bump, the category suggestions, and the pack picker's order.
 * Covered by `__tests__/addToPack.test.ts`.
 */

interface PackItemLike {
  id: string;
  packId: string;
  catalogItemId?: number | null;
  category?: string | null;
  deleted: boolean;
}

/** Ids of packs with a live entry for this product. */
export function packsHoldingCatalogItem(
  packItems: readonly PackItemLike[],
  catalogItemId: number | null | undefined,
): Set<string> {
  const ids = new Set<string>();
  if (catalogItemId == null) return ids;
  for (const item of packItems) {
    if (!item.deleted && item.catalogItemId === catalogItemId) ids.add(item.packId);
  }
  return ids;
}

/** The pack's existing live entry for this product, which "Add Another" raises the quantity of. */
export function findDuplicatePackItem<T extends PackItemLike>(
  packItems: readonly T[],
  { packId, catalogItemId }: { packId: string; catalogItemId: number | null | undefined },
): T | undefined {
  if (catalogItemId == null) return undefined;
  return packItems.find(
    (item) => !item.deleted && item.packId === packId && item.catalogItemId === catalogItemId,
  );
}

/**
 * Category suggestions: the catalog's own categories first (most specific last in the catalog's
 * breadcrumb, so reversed), then the groups this pack already uses. Case-insensitive de-dupe,
 * first spelling wins, blanks dropped.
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
  for (const category of [...(catalogCategories ?? [])].reverse()) push(category);
  for (const item of packItems) {
    if (!item.deleted && item.packId === packId) push(item.category);
  }
  return out.slice(0, limit);
}

/** The category the details step starts with: the catalog's most specific category, if any. */
export function defaultCategory(catalogCategories: readonly string[] | null | undefined): string {
  const list = catalogCategories ?? [];
  return list[list.length - 1]?.trim() ?? '';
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
export function orderPacksForPicker<T extends PackLike>(packs: readonly T[], query = ''): T[] {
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
  const n = typeof value === 'number' ? value : Number.parseInt(value.replace(/\D/g, ''), 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.floor(n), 999);
}

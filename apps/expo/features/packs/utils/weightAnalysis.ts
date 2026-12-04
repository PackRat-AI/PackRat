import { normalize, parseWeightUnit } from '@packrat/units';
import type { PackItem } from '../types';

export type AnalysisItem = Pick<
  PackItem,
  'id' | 'name' | 'weight' | 'weightUnit' | 'quantity' | 'worn' | 'consumable'
> & { category: string | null };

export const UNCATEGORIZED = 'Uncategorized';
export const OTHER_SLICE = 'Other';
const MAX_NAMED_SLICES = 5;
const HEAVIEST_COUNT = 5;

/** Base weight classes in grams. Under 5 lb, under 10 lb, under 20 lb, then traditional. */
const GRAMS_PER_POUND = 453.59237;
export const BASE_WEIGHT_CLASS_LIMITS = Object.freeze({
  superUltralight: 5 * GRAMS_PER_POUND,
  ultralight: 10 * GRAMS_PER_POUND,
  lightweight: 20 * GRAMS_PER_POUND,
} as const);

export type BaseWeightClass = 'superUltralight' | 'ultralight' | 'lightweight' | 'traditional';

export type WeightedItem<T extends AnalysisItem = AnalysisItem> = {
  item: T;
  grams: number;
  /** Share of the category this item sits in, 0–1. */
  shareOfCategory: number;
  /** Share of the analysed weight, 0–1. */
  shareOfTotal: number;
};

export type CategoryWeight<T extends AnalysisItem = AnalysisItem> = {
  name: string;
  grams: number;
  share: number;
  /** Heaviest first. */
  items: WeightedItem<T>[];
};

export type WeightSlice = { name: string; grams: number; share: number; isOther: boolean };

export type WeightAnalysis<T extends AnalysisItem = AnalysisItem> = {
  baseGrams: number;
  wornGrams: number;
  consumableGrams: number;
  totalGrams: number;
  baseClass: BaseWeightClass;
  /** Grams the category breakdown covers: base only, or everything carried. */
  analysedGrams: number;
  /** Heaviest first. */
  categories: CategoryWeight<T>[];
  /** The heaviest categories by name, the rest folded into one Other slice. */
  slices: WeightSlice[];
  heaviestItems: WeightedItem<T>[];
};

export function itemGrams(item: AnalysisItem): number {
  const grams =
    normalize({ weight: item.weight, unit: parseWeightUnit({ value: item.weightUnit }) }) *
    item.quantity;
  return Number.isFinite(grams) && grams > 0 ? grams : 0;
}

export function classifyBaseWeight(baseGrams: number): BaseWeightClass {
  if (baseGrams < BASE_WEIGHT_CLASS_LIMITS.superUltralight) return 'superUltralight';
  if (baseGrams < BASE_WEIGHT_CLASS_LIMITS.ultralight) return 'ultralight';
  if (baseGrams < BASE_WEIGHT_CLASS_LIMITS.lightweight) return 'lightweight';
  return 'traditional';
}

function share({ part, whole }: { part: number; whole: number }): number {
  return whole > 0 ? part / whole : 0;
}

/**
 * Breaks a pack's weight down the way gear-list tools do: base (everything not worn or
 * consumed), worn, consumable and total, then where the weight goes by category and item.
 * A worn item that is also consumable counts as worn. With `includeWornAndConsumable` off, the
 * category and item breakdown covers base gear only.
 */
export function computeWeightAnalysis<T extends AnalysisItem>({
  items,
  includeWornAndConsumable,
}: {
  items: readonly T[];
  includeWornAndConsumable: boolean;
}): WeightAnalysis<T> {
  let baseGrams = 0;
  let wornGrams = 0;
  let consumableGrams = 0;
  const analysed: { item: T; grams: number }[] = [];

  for (const item of items) {
    const grams = itemGrams(item);
    if (item.worn) wornGrams += grams;
    else if (item.consumable) consumableGrams += grams;
    else baseGrams += grams;
    if (includeWornAndConsumable || (!item.worn && !item.consumable)) {
      analysed.push({ item, grams });
    }
  }

  const analysedGrams = analysed.reduce((sum, entry) => sum + entry.grams, 0);
  const byCategory = new Map<string, { item: T; grams: number }[]>();
  for (const entry of analysed) {
    const name = entry.item.category?.trim() || UNCATEGORIZED;
    const bucket = byCategory.get(name) ?? [];
    bucket.push(entry);
    byCategory.set(name, bucket);
  }

  const categories: CategoryWeight<T>[] = [...byCategory.entries()]
    .map(([name, entries]) => {
      const grams = entries.reduce((sum, entry) => sum + entry.grams, 0);
      return {
        name,
        grams,
        share: share({ part: grams, whole: analysedGrams }),
        items: entries
          .map((entry) => ({
            item: entry.item,
            grams: entry.grams,
            shareOfCategory: share({ part: entry.grams, whole: grams }),
            shareOfTotal: share({ part: entry.grams, whole: analysedGrams }),
          }))
          .sort((a, b) => b.grams - a.grams || a.item.name.localeCompare(b.item.name)),
      };
    })
    .sort((a, b) => b.grams - a.grams || a.name.localeCompare(b.name));

  const named = categories.length > MAX_NAMED_SLICES + 1 ? MAX_NAMED_SLICES : categories.length;
  const slices: WeightSlice[] = categories.slice(0, named).map((category) => ({
    name: category.name,
    grams: category.grams,
    share: category.share,
    isOther: false,
  }));
  const rest = categories.slice(named);
  if (rest.length > 0) {
    const grams = rest.reduce((sum, category) => sum + category.grams, 0);
    slices.push({
      name: OTHER_SLICE,
      grams,
      share: share({ part: grams, whole: analysedGrams }),
      isOther: true,
    });
  }

  const heaviestItems = categories
    .flatMap((category) => category.items)
    .sort((a, b) => b.grams - a.grams || a.item.name.localeCompare(b.item.name))
    .slice(0, HEAVIEST_COUNT);

  return {
    baseGrams,
    wornGrams,
    consumableGrams,
    totalGrams: baseGrams + wornGrams + consumableGrams,
    baseClass: classifyBaseWeight(baseGrams),
    analysedGrams,
    categories,
    slices: slices.filter((slice) => slice.grams > 0),
    heaviestItems,
  };
}

/**
 * A weight for reading, in the user's unit system: kilograms with grams below one kilogram, or
 * pounds with ounces below one pound.
 */
export function formatAnalysisWeight({
  grams,
  unit,
}: {
  grams: number;
  unit: 'kg' | 'lb';
}): string {
  const safe = Number.isFinite(grams) && grams > 0 ? grams : 0;
  if (unit === 'kg') {
    if (safe < 1000) return `${Math.round(safe)} g`;
    return `${parseFloat((safe / 1000).toFixed(2))} kg`;
  }
  const pounds = safe / GRAMS_PER_POUND;
  if (pounds < 1) return `${parseFloat((pounds * 16).toFixed(1))} oz`;
  return `${parseFloat(pounds.toFixed(2))} lb`;
}

/** A 0–1 share as a whole percent, showing "<1%" rather than a misleading 0% for a sliver. */
export function formatShare(share: number): string {
  if (!(share > 0)) return '0%';
  const percent = Math.round(share * 100);
  return percent === 0 ? '<1%' : `${percent}%`;
}

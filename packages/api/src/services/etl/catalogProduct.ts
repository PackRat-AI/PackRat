import type { NewCatalogItem, NewCatalogItemOffer } from '@packrat/db/schema';
import { isString } from '@packrat/guards';

/**
 * Identity of a catalog product across retailers and variants: brand and
 * name, each reduced to ASCII letters and digits, then lower-cased.
 *
 * Stripping before lower-casing keeps the result independent of locale, so it
 * matches the SQL in scripts/catalog-products-cutover.sql exactly:
 *   lower(regexp_replace(coalesce(brand, ''), '[^a-zA-Z0-9]', '', 'g')) || '|' ||
 *   lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g'))
 */
export function catalogProductKey({
  brand,
  name,
}: {
  brand?: string | null;
  name: string;
}): string {
  return `${asciiAlphanumeric(brand ?? '').toLowerCase()}|${asciiAlphanumeric(name).toLowerCase()}`;
}

const asciiAlphanumeric = (value: string): string =>
  [...value]
    .filter(
      (char) =>
        (char >= 'a' && char <= 'z') ||
        (char >= 'A' && char <= 'Z') ||
        (char >= '0' && char <= '9'),
    )
    .join('');

const GRAMS_PER_UNIT = Object.freeze({ g: 1, oz: 28.3495, lb: 453.592, kg: 1000 } as const);

// Nothing carried on a trail weighs under 3 g or over 25 kg; values outside
// this band are scraper or unit errors, not products.
const MIN_PLAUSIBLE_GRAMS = 3;
const MAX_PLAUSIBLE_GRAMS = 25_000;

type WeightRange = { min: number; max: number };

const DEFAULT_WEIGHT_RANGE: WeightRange = {
  min: MIN_PLAUSIBLE_GRAMS,
  max: MAX_PLAUSIBLE_GRAMS,
};

// Category patterns (hoisted for lint/performance/useTopLevelRegex). Specific
// accessories (e.g. "Backpack Raincover") are checked before broader categories.
const RAINCOVER_PATTERN = /\b(?:rain\s*cover|raincover|pack\s*cover)\b/;
const HEADLAMP_PATTERN = /\b(?:head\s*lamp|headlamp)\b/;
const WATER_FILTER_PATTERN = /\b(?:water\s*filter|water\s*purifier)\b/;
const TREKKING_POLE_PATTERN = /\btrekking\s*poles?\b/;
const QUILT_PATTERN = /\bquilt\b/;
const SLEEPING_PAD_PATTERN = /\bsleeping\s*pads?\b/;
const SLEEPING_BAG_PATTERN = /\bsleeping\s*bags?\b/;
const BACKPACK_PATTERN = /\bbackpacks?\b/;
const STOVE_PATTERN = /\bstoves?\b/;
const HEAVY_STOVE_PATTERN = /\b(?:2-burner|two-burner|camp\s*chef|griddle|wood\s*stove)\b/;
const TENT_PATTERN = /\btents?\b/;
const COMPACT_TENT_PATTERN = /\b(?:ultralight|1[- ]?person|2[- ]?person|1p|2p|2)\b/;
const LARGE_TENT_PATTERN =
  /\b(?:[4-9][- ]?person|[4-9]p|car\s*camping|basecamp|rooftop|roof\s*top|canvas|wall\s*tent)\b/;
const EXPEDITION_TENT_PATTERN = /\b(?:rooftop|roof\s*top|canvas|wall\s*tent)\b/;

// Description weight extraction patterns.
const LABELLED_WEIGHT_PATTERN =
  /\b(?:packaged\s+weight|packed\s+weight|trail\s+weight|minimum\s+weight|min\.?\s+weight|total\s+weight|average\s+weight|weight)\s*(?::|is|of|only|approx\.?|about)?\s*(?:(\d+(?:\.\d+)?)\s*(?:lbs?\.?|pounds?)\s+(\d+(?:\.\d+)?)\s*(?:oz\.?|ounces?)|(\d+(?:\.\d+)?)\s*(kg|kilograms?|g|grams?|lbs?|pounds?|oz|ounces?)\b)/i;
const WEIGHS_CLAUSE_PATTERN =
  /\bweighs\s+(?:only\s+|just\s+|approx\.?\s+|about\s+)?(?:(\d+(?:\.\d+)?)\s*(?:lbs?\.?|pounds?)\s+(\d+(?:\.\d+)?)\s*(?:oz\.?|ounces?)|(\d+(?:\.\d+)?)\s*(kg|kilograms?|g|grams?|lbs?|pounds?|oz|ounces?)\b)/i;

const TRAILING_DOT_PATTERN = /\.$/;
const roundGrams = (grams: number): number => Math.round(grams * 100) / 100;

function gramsForUnit({ value, unit }: { value: number; unit: string }): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const normalized = unit.toLowerCase().replace(TRAILING_DOT_PATTERN, '');
  if (normalized === 'g' || normalized === 'gram' || normalized === 'grams') {
    return value * GRAMS_PER_UNIT.g;
  }
  if (normalized === 'oz' || normalized === 'ounce' || normalized === 'ounces') {
    return value * GRAMS_PER_UNIT.oz;
  }
  if (
    normalized === 'lb' ||
    normalized === 'lbs' ||
    normalized === 'pound' ||
    normalized === 'pounds'
  ) {
    return value * GRAMS_PER_UNIT.lb;
  }
  if (normalized === 'kg' || normalized === 'kilogram' || normalized === 'kilograms') {
    return value * GRAMS_PER_UNIT.kg;
  }
  return null;
}

/**
 * Returns the plausible weight range in grams for a catalog item based on its
 * name and categories, falling back to the global trail-gear band.
 */
export function getCategoryWeightRange({
  name,
  categories,
}: {
  name?: string | null;
  categories?: string[] | null;
}): WeightRange {
  const haystack = `${name ?? ''} ${(categories ?? []).filter(isString).join(' ')}`.toLowerCase();
  if (!haystack.trim()) return DEFAULT_WEIGHT_RANGE;

  if (RAINCOVER_PATTERN.test(haystack)) return { min: 15, max: 600 };
  if (HEADLAMP_PATTERN.test(haystack)) return { min: 15, max: 500 };
  if (WATER_FILTER_PATTERN.test(haystack)) return { min: 20, max: 1_200 };
  if (TREKKING_POLE_PATTERN.test(haystack)) return { min: 100, max: 1_200 };
  if (QUILT_PATTERN.test(haystack)) return { min: 250, max: 2_000 };
  if (SLEEPING_PAD_PATTERN.test(haystack)) return { min: 150, max: 3_000 };
  if (SLEEPING_BAG_PATTERN.test(haystack)) return { min: 250, max: 3_500 };
  if (BACKPACK_PATTERN.test(haystack)) return { min: 150, max: 4_500 };
  if (STOVE_PATTERN.test(haystack) && !HEAVY_STOVE_PATTERN.test(haystack)) {
    return { min: 15, max: 1_500 };
  }
  if (TENT_PATTERN.test(haystack)) {
    if (COMPACT_TENT_PATTERN.test(haystack) && !LARGE_TENT_PATTERN.test(haystack)) {
      return { min: 250, max: 3_000 };
    }
    if (!EXPEDITION_TENT_PATTERN.test(haystack)) {
      return { min: 250, max: 12_000 };
    }
  }

  return DEFAULT_WEIGHT_RANGE;
}

function parseMatchedWeight(match: RegExpExecArray | null): number | null {
  if (!match) return null;
  const lbRaw = match.at(1);
  const ozRaw = match.at(2);
  if (lbRaw !== undefined && ozRaw !== undefined) {
    const lbs = Number.parseFloat(lbRaw);
    const oz = Number.parseFloat(ozRaw);
    if (!Number.isFinite(lbs) || !Number.isFinite(oz) || lbs < 0 || oz < 0) return null;
    const total = lbs * GRAMS_PER_UNIT.lb + oz * GRAMS_PER_UNIT.oz;
    return total > 0 ? roundGrams(total) : null;
  }

  const singleRaw = match.at(3);
  const unitRaw = match.at(4);
  if (singleRaw !== undefined && unitRaw !== undefined) {
    const grams = gramsForUnit({ value: Number.parseFloat(singleRaw), unit: unitRaw });
    return grams === null ? null : roundGrams(grams);
  }
  return null;
}

/**
 * Extracts a product weight in grams from a catalog item's description text.
 */
export function extractWeightFromDescription({
  description,
}: {
  description?: string | null;
}): number | null {
  if (!description) return null;
  const labelled = parseMatchedWeight(LABELLED_WEIGHT_PATTERN.exec(description));
  if (labelled !== null) return labelled;
  return parseMatchedWeight(WEIGHS_CLAUSE_PATTERN.exec(description));
}

const isWithinRange = ({ grams, range }: { grams: number; range: WeightRange }): boolean =>
  grams >= range.min && grams <= range.max;

/**
 * Normalises a scraped weight to grams, reconciles shipping-weight inflation
 * against description text when available, and drops implausible values so a
 * bad listing stores no weight instead of a wrong one.
 */
export function normalizeCatalogWeight({
  weight,
  weightUnit,
  name,
  categories,
  description,
}: Pick<NewCatalogItem, 'weight' | 'weightUnit'> &
  Partial<Pick<NewCatalogItem, 'name' | 'categories' | 'description'>>): Pick<
  NewCatalogItem,
  'weight' | 'weightUnit'
> {
  const range = getCategoryWeightRange({ name, categories });
  const rawScrapedGrams =
    weight != null && weightUnit != null ? gramsForUnit({ value: weight, unit: weightUnit }) : null;
  const scrapedGrams = rawScrapedGrams === null ? null : roundGrams(rawScrapedGrams);
  const scrapedPlausible = scrapedGrams !== null && isWithinRange({ grams: scrapedGrams, range });

  const descGrams = extractWeightFromDescription({ description });
  const descPlausible = descGrams !== null && isWithinRange({ grams: descGrams, range });

  if (scrapedPlausible && scrapedGrams !== null) {
    if (descPlausible && descGrams !== null && scrapedGrams > descGrams * 2) {
      return { weight: descGrams, weightUnit: 'g' };
    }
    return { weight: scrapedGrams, weightUnit: 'g' };
  }

  if (descPlausible && descGrams !== null) {
    return { weight: descGrams, weightUnit: 'g' };
  }

  return { weight: null, weightUnit: null };
}

function reconcileGroupWeight({
  weights,
}: {
  weights: number[];
}): Pick<NewCatalogItem, 'weight' | 'weightUnit'> {
  if (weights.length === 0) return { weight: null, weightUnit: null };
  const sorted = [...weights].sort((a, b) => a - b);
  const lightest = sorted.at(0);
  if (lightest === undefined) return { weight: null, weightUnit: null };
  // For 1-2 offers, prefer the lightest plausible weight so a shipping-weight
  // outlier on one retailer listing never inflates the product row.
  if (sorted.length <= 2) return { weight: lightest, weightUnit: 'g' };
  const median = sorted.at(Math.floor((sorted.length - 1) / 2)) ?? lightest;
  return { weight: median, weightUnit: 'g' };
}

type ProductGroup = {
  productKey: string;
  product: NewCatalogItem;
  offers: Omit<NewCatalogItemOffer, 'catalogItemId'>[];
};

/**
 * Collapses SKU-unique listings into one product per productKey. The first
 * listing seeds the product row; later listings fill fields it left empty.
 * Every listing becomes an offer.
 */
export function groupItemsByProduct({
  items,
  existingProductKeyBySku = new Map(),
}: {
  items: NewCatalogItem[];
  existingProductKeyBySku?: ReadonlyMap<string, string>;
}): ProductGroup[] {
  // A listing already stored as an offer stays with its product even if the
  // store has since renamed it, and pulls same-named listings in this batch
  // along with it.
  const existingKeyByComputedKey = new Map<string, string>();
  for (const item of items) {
    const existingKey = existingProductKeyBySku.get(item.sku);
    if (existingKey !== undefined) {
      existingKeyByComputedKey.set(catalogProductKey(item), existingKey);
    }
  }

  const groups = new Map<string, { group: ProductGroup; weights: number[] }>();

  for (const item of items) {
    const computedKey = catalogProductKey(item);
    const productKey =
      existingProductKeyBySku.get(item.sku) ??
      existingKeyByComputedKey.get(computedKey) ??
      computedKey;
    const offer = {
      sku: item.sku,
      productUrl: item.productUrl,
      price: item.price,
      currency: item.currency,
      seller: item.seller,
      availability: item.availability,
      color: item.color,
      size: item.size,
      condition: item.condition,
      productSku: item.productSku,
    };
    const weight = normalizeCatalogWeight(item);
    const entry = groups.get(productKey);

    if (!entry) {
      groups.set(productKey, {
        group: {
          productKey,
          product: { ...item, ...weight, productKey },
          offers: [offer],
        },
        weights: weight.weight === null || weight.weight === undefined ? [] : [weight.weight],
      });
      continue;
    }

    entry.group.offers.push(offer);
    if (weight.weight !== null && weight.weight !== undefined) {
      entry.weights.push(weight.weight);
    }
    for (const [key, value] of Object.entries(item)) {
      if (key === 'weight' || key === 'weightUnit') continue;
      const field = key as keyof NewCatalogItem;
      if (entry.group.product[field] == null && value != null) {
        Object.assign(entry.group.product, { [field]: value });
      }
    }
  }

  return [...groups.values()].map(({ group, weights }) => {
    const reconciled = reconcileGroupWeight({ weights });
    return {
      ...group,
      product: { ...group.product, ...reconciled },
    };
  });
}

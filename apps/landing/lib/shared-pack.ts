/**
 * Shared pack pages (`packratai.com/packs/{id}`). Used by both halves of the
 * page: the Worker in `worker/index.ts`, which fetches the pack and writes its
 * link-preview tags into the static `/packs` shell, and the client view that
 * renders it. Kept free of React and Next imports so the Worker can bundle it.
 */
import { z } from 'zod';
import { siteConfig } from '../config/site';
import type { MetaTag } from './shared-post';

const WEIGHT_UNITS = ['g', 'kg', 'oz', 'lb'] as const;

/** `GET /api/packs/public/:packId` response. Mirrors `PublicPackSchema` in `@packrat/schemas`. */
const SharedPackSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.string(),
  itemCount: z.number(),
  totalGrams: z.number(),
  baseGrams: z.number(),
  wornGrams: z.number(),
  consumableGrams: z.number(),
  categories: z.array(
    z.object({
      name: z.string().nullable(),
      totalGrams: z.number(),
      items: z.array(
        z.object({
          name: z.string(),
          weight: z.number(),
          weightUnit: z.enum(WEIGHT_UNITS),
          quantity: z.number(),
          worn: z.boolean(),
          consumable: z.boolean(),
        }),
      ),
    }),
  ),
});

export type SharedPack = z.infer<typeof SharedPackSchema>;
export type SharedPackItem = SharedPack['categories'][number]['items'][number];

/** Narrows the public-pack API response, or `undefined` if it isn't one. */
export function toSharedPack(value: unknown): SharedPack | undefined {
  const result = SharedPackSchema.safeParse(value);
  return result.success ? result.data : undefined;
}

/** What the Worker hands the page, embedded as JSON in the HTML. */
export type SharedPackPayload =
  | { status: 'ok'; pack: SharedPack }
  | { status: 'not-found' }
  | { status: 'error' };

/** `id` of the `<script type="application/json">` carrying the payload. */
export const SHARED_PACK_DATA_ID = 'shared-pack-data';

const SHARE_PATH_PATTERN = /^\/packs\/([^/]+)\/?$/;
const PACK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The pack id in a `/packs/{id}` path, or `null` when the path is not a well-formed share link. */
export function parsePackId(pathname: string): string | null {
  const match = SHARE_PATH_PATTERN.exec(pathname);
  const id = match?.[1];
  return id && PACK_ID_PATTERN.test(id) ? id : null;
}

export function sharedPackUrl(packId: string): string {
  return `${siteConfig.url}/packs/${packId}`;
}

/** Custom-scheme link the apps route to the pack. A tap on a same-domain link
 *  never triggers the universal link, so the page needs this to open the app. */
export function sharedPackAppUrl(packId: string): string {
  return `packrat://pack/${packId}`;
}

// ── Weights ─────────────────────────────────────────────────────────────────

type UnitSystem = 'metric' | 'imperial';

const GRAMS_PER_OUNCE = 28.349523125;
const GRAMS_PER_POUND = 453.59237;

/** The system most of the pack's items were weighed in, so totals read in the owner's units. */
export function packUnitSystem(pack: Pick<SharedPack, 'categories'>): UnitSystem {
  let imperial = 0;
  let metric = 0;
  for (const category of pack.categories) {
    for (const item of category.items) {
      if (item.weightUnit === 'oz' || item.weightUnit === 'lb') imperial += 1;
      else metric += 1;
    }
  }
  return imperial > metric ? 'imperial' : 'metric';
}

const trim = ({ value, digits }: { value: number; digits: number }): string =>
  Number.parseFloat(value.toFixed(digits)).toString();

/** A gram total in the given system: `850 g`, `5.6 kg`, `12.3 oz`, `4.25 lb`. */
export function formatGrams({ grams, system }: { grams: number; system: UnitSystem }): string {
  if (system === 'imperial') {
    return grams < GRAMS_PER_POUND
      ? `${trim({ value: grams / GRAMS_PER_OUNCE, digits: 1 })} oz`
      : `${trim({ value: grams / GRAMS_PER_POUND, digits: 2 })} lb`;
  }
  return grams < 1000 ? `${Math.round(grams)} g` : `${trim({ value: grams / 1000, digits: 2 })} kg`;
}

/** An item's weight as its owner entered it: `1.2 kg`, `3 × 50 g`. */
export function formatItemWeight(item: Pick<SharedPackItem, 'weight' | 'weightUnit' | 'quantity'>) {
  const weight = `${trim({ value: item.weight, digits: 2 })} ${item.weightUnit}`;
  return item.quantity > 1 ? `${item.quantity} × ${weight}` : weight;
}

// ── Link previews ───────────────────────────────────────────────────────────

export function sharedPackTitle(pack: Pick<SharedPack, 'name'>): string {
  return `${pack.name} | PackRat`;
}

export function sharedPackDescription(pack: SharedPack): string {
  const description = pack.description?.trim();
  if (description) return description;
  const total = formatGrams({ grams: pack.totalGrams, system: packUnitSystem(pack) });
  const items = pack.itemCount === 1 ? '1 item' : `${pack.itemCount} items`;
  return `A packing list on PackRat: ${items}, ${total} in total.`;
}

/** Link-preview tags for a pack: Open Graph for Messages, WhatsApp, Facebook and Slack; Twitter for X. */
export function sharedPackMetaTags(pack: SharedPack): MetaTag[] {
  const title = pack.name;
  const description = sharedPackDescription(pack);
  return [
    { name: 'description', content: description },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: siteConfig.name },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:url', content: sharedPackUrl(pack.id) },
    { name: 'twitter:card', content: 'summary' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
  ];
}

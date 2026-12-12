/**
 * Client-side implementations of the assistant's pack tools.
 *
 * `listUserPacks` and `addItemToPack` are declared on the server with no
 * `execute` (packages/api/src/utils/ai/tools.ts), so the model's call is
 * streamed to the client and answered from the local store. That keeps reads
 * consistent with what the user is looking at and keeps writes on the offline
 * path — but it means every client MUST answer both tools. A client that
 * ignores one leaves the tool call unresolved and the turn stalls forever.
 *
 * These helpers hold the shared logic so the remote chat screen and the
 * on-device toolset cannot drift apart.
 */

import { WeightUnitSchema } from '@packrat/schemas/constants';
import { z } from 'zod';
import type { PackInStore, PackItem, PackItemInput } from '../types';
import { matchPacksByName, type PackMatchSummary } from './matchPacksByName';

export const ListUserPacksInputSchema = z.object({ nameQuery: z.string().nullish() });
export type ListUserPacksInput = z.infer<typeof ListUserPacksInputSchema>;

export const AddItemToPackInputSchema = z.object({
  packId: z.string(),
  name: z.string(),
  weight: z.number().optional(),
  weightUnit: WeightUnitSchema.optional(),
  quantity: z.number().optional(),
  category: z.string().optional(),
  consumable: z.boolean().optional(),
  worn: z.boolean().optional(),
  notes: z.string().optional(),
  catalogItemId: z.string().optional(),
});
export type AddItemToPackInput = z.infer<typeof AddItemToPackInputSchema>;

export type ToolResult<T> = { success: true; data: T } | { success: false; error: string };

/**
 * Resolve a pack name the user mentioned into pack ids the model can use.
 *
 * Returns the match list rather than a single pack: when a query matches
 * several packs the model needs to see them all so it can ask which one,
 * instead of silently writing to the wrong pack.
 */
export function listUserPacksFromStore({
  packs,
  nameQuery,
}: {
  packs: Record<string, PackInStore>;
  nameQuery?: string | null;
}): ToolResult<PackMatchSummary[]> {
  const matches = matchPacksByName({ packs: Object.values(packs), nameQuery });
  return { success: true, data: matches };
}

/**
 * Reduce a pack name or a model-invented id to a comparable slug: lowercase
 * letters and digits, every other run of characters collapsed to one hyphen.
 * "Enchantments Overnighter" and "enchantments-overnighter" both become
 * "enchantments-overnighter".
 */
function slugify(value: string): string {
  let slug = '';
  for (const char of value.toLocaleLowerCase()) {
    const isWordChar = char.toLocaleUpperCase() !== char || (char >= '0' && char <= '9');
    if (isWordChar) slug += char;
    else if (slug && !slug.endsWith('-')) slug += '-';
  }
  return slug.endsWith('-') ? slug.slice(0, -1) : slug;
}

/**
 * Find the live pack a tool call refers to.
 *
 * Tries the value as a pack id first. Small on-device models often skip
 * `listUserPacks` and pass the pack's name, or a slug of it, as the id, so on
 * an id miss the value is matched against pack names by slug — but only when
 * exactly one live pack matches, so an ambiguous name never picks a pack.
 */
export function resolvePackRef({
  packs,
  ref,
}: {
  packs: Record<string, PackInStore>;
  ref: string;
}): PackInStore | undefined {
  const byId = packs[ref];
  if (byId && !byId.deleted) return byId;

  const target = slugify(ref);
  if (!target) return undefined;
  const matches = Object.values(packs).filter(
    (pack) => !pack.deleted && slugify(pack.name) === target,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export type PackNotFound = {
  success: false;
  error: string;
  availablePacks: { id: string; name: string }[];
};

/**
 * Failure result for a pack ref that resolves to nothing.
 *
 * Carries the user's live packs so the model can retry with a real id in the
 * same turn instead of asking the user to repeat a name they already typed.
 */
export function packNotFound({
  packs,
  ref,
}: {
  packs: Record<string, PackInStore>;
  ref: string;
}): PackNotFound {
  return {
    success: false,
    error: `No pack matches "${ref}". Retry with the id of the matching pack from availablePacks.`,
    availablePacks: matchPacksByName({ packs: Object.values(packs) }).map(({ id, name }) => ({
      id,
      name,
    })),
  };
}

/** Catalog ids in the API are numeric; a non-numeric value from the model means
 *  "not a catalog item" rather than an error. */
function parseCatalogItemId(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Build the pack-item payload for an `addItemToPack` call.
 *
 * Split out from the write itself so the defaulting rules are unit testable
 * without a Legend-State store: an item added without a weight silently
 * degrades the pack totals the app exists to compute, so the defaults matter.
 */
export function buildPackItemInput(input: AddItemToPackInput): PackItemInput {
  return {
    name: input.name.trim(),
    weight: input.weight ?? 0,
    weightUnit: input.weightUnit ?? 'g',
    quantity: Math.max(1, Math.floor(input.quantity ?? 1)),
    category: input.category?.trim() || 'general',
    consumable: input.consumable ?? false,
    worn: input.worn ?? false,
    notes: input.notes,
    catalogItemId: parseCatalogItemId(input.catalogItemId),
  };
}

/**
 * Validate an `addItemToPack` call against the local store and produce the item
 * payload to write.
 *
 * Returns the resolved pack so the caller can confirm which pack it wrote to —
 * the assistant has to name the pack back to the user, and it must not claim
 * success against a pack that is deleted or was never there.
 */
export function prepareAddItemToPack({
  packs,
  input,
}: {
  packs: Record<string, PackInStore>;
  input: AddItemToPackInput;
}): ToolResult<{ pack: PackInStore; itemData: PackItemInput }> | PackNotFound {
  const pack = resolvePackRef({ packs, ref: input.packId });
  if (!pack) return packNotFound({ packs, ref: input.packId });

  if (!input.name.trim()) {
    return { success: false, error: 'An item name is required.' };
  }

  return { success: true, data: { pack, itemData: buildPackItemInput(input) } };
}

/** Shape the tool output the model sees after a successful add. */
export function describeAddedItem({
  pack,
  item,
}: {
  pack: PackInStore;
  item: Pick<PackItem, 'id' | 'name' | 'quantity' | 'weight' | 'weightUnit' | 'category'>;
}) {
  return {
    packId: pack.id,
    packName: pack.name,
    item: {
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      weight: item.weight,
      weightUnit: item.weightUnit,
      category: item.category,
    },
  };
}

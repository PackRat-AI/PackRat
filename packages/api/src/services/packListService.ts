import { createDb } from '@packrat/api/db';
import type { PackCategory } from '@packrat/constants';
import { packItems, packs } from '@packrat/db/schema';
import { and, desc, eq, ilike, ne } from 'drizzle-orm';

/** Pack item columns for list responses: everything except the 1536-dim embedding. */
export const PACK_ITEM_LIST_COLUMNS = Object.freeze({
  id: true,
  name: true,
  description: true,
  weight: true,
  weightUnit: true,
  quantity: true,
  category: true,
  consumable: true,
  worn: true,
  image: true,
  notes: true,
  packId: true,
  catalogItemId: true,
  userId: true,
  deleted: true,
  isAIGenerated: true,
  templateItemId: true,
  gearItemId: true,
  createdAt: true,
  updatedAt: true,
} as const);

export const EXPLORE_DEFAULT_LIMIT = 50;

/**
 * Explore: other people's public packs, newest first. The viewer's own packs
 * (public or private) live in My Packs and are never listed here.
 */
export async function listExplorePacks({
  viewerId,
  search,
  category,
  limit = EXPLORE_DEFAULT_LIMIT,
  offset = 0,
}: {
  viewerId: string;
  /** Case-insensitive match on the pack name. */
  search?: string;
  category?: PackCategory;
  limit?: number;
  offset?: number;
}) {
  const term = search?.trim();
  const db = createDb();
  return db.tag('packs.explore').query.packs.findMany({
    where: and(
      eq(packs.isPublic, true),
      eq(packs.deleted, false),
      ne(packs.userId, viewerId),
      term ? ilike(packs.name, `%${escapeLike(term)}%`) : undefined,
      category ? eq(packs.category, category) : undefined,
    ),
    // id breaks updatedAt ties so offset pages never repeat or skip a pack.
    orderBy: [desc(packs.updatedAt), desc(packs.id)],
    limit,
    offset,
    with: {
      items: { columns: PACK_ITEM_LIST_COLUMNS, where: eq(packItems.deleted, false) },
    },
  });
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

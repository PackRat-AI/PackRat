import { createDb } from '@packrat/api/db';
import { packItems, packs } from '@packrat/db/schema';
import { and, eq, or, sql } from 'drizzle-orm';

// Copies a pack someone can see (public, or their own) into a new private pack
// they own. Items are copied inside Postgres with INSERT … SELECT so their
// 1536-dim embeddings move table-to-table without crossing to the Worker or
// being regenerated: the copy carries the same text, so the same vectors.

export type DuplicatePackResult =
  | { ok: true; packId: string; created: boolean }
  | { ok: false; reason: 'not_found' | 'id_taken' };

export function duplicateName(name: string): string {
  return `${name} (copy)`;
}

export async function duplicatePack({
  sourcePackId,
  newPackId,
  userId,
}: {
  sourcePackId: string;
  /** Client-supplied so a retried request is a no-op rather than a second copy. */
  newPackId: string;
  userId: string;
}): Promise<DuplicatePackResult> {
  const db = createDb();

  // A replayed request finds its own earlier copy and returns it unchanged.
  const [existing] = await db
    .tag('packs.duplicate.existing')
    .select({ id: packs.id, userId: packs.userId })
    .from(packs)
    .where(eq(packs.id, newPackId))
    .limit(1);
  if (existing) {
    return existing.userId === userId
      ? { ok: true, packId: existing.id, created: false }
      : { ok: false, reason: 'id_taken' };
  }

  const now = new Date();
  return db.transaction(async (tx): Promise<DuplicatePackResult> => {
    // Someone else's private pack reads as missing, matching GET /packs/:packId.
    // FOR SHARE holds the source row until the copy commits, so an owner making
    // the pack private waits rather than racing the item copy below.
    const [source] = await tx
      .select({
        name: packs.name,
        description: packs.description,
        category: packs.category,
        tags: packs.tags,
      })
      .from(packs)
      .where(
        and(
          eq(packs.id, sourcePackId),
          eq(packs.deleted, false),
          or(eq(packs.isPublic, true), eq(packs.userId, userId)),
        ),
      )
      .limit(1)
      .for('share');
    if (!source) return { ok: false, reason: 'not_found' };

    // Two overlapping requests with the same id: the loser finds the winner's row.
    const [inserted] = await tx
      .insert(packs)
      .values({
        id: newPackId,
        userId,
        name: duplicateName(source.name),
        description: source.description,
        category: source.category,
        tags: source.tags,
        isPublic: false,
        deleted: false,
        isAIGenerated: false,
        localCreatedAt: now,
        localUpdatedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: packs.id })
      .returning();
    if (!inserted) {
      const [winner] = await tx
        .select({ userId: packs.userId })
        .from(packs)
        .where(eq(packs.id, newPackId))
        .limit(1);
      return winner?.userId === userId
        ? { ok: true, packId: newPackId, created: false }
        : { ok: false, reason: 'id_taken' };
    }

    // Template and gear links belong to the original owner, so the copy drops them.
    await tx.execute(sql`
      insert into ${packItems} (
        id, name, description, weight, weight_unit, quantity, category, consumable,
        worn, image, notes, pack_id, catalog_item_id, user_id, deleted,
        is_ai_generated, embedding, created_at, updated_at
      )
      select
        gen_random_uuid()::text, name, description, weight, weight_unit, quantity,
        category, consumable, worn, image, notes, ${newPackId}, catalog_item_id,
        ${userId}, false, is_ai_generated, embedding, ${now.toISOString()}::timestamp,
        ${now.toISOString()}::timestamp
      from ${packItems}
      where pack_id = ${sourcePackId} and deleted = false
    `);

    return { ok: true, packId: newPackId, created: true };
  });
}

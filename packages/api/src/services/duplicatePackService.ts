import { createDb } from '@packrat/api/db';
import { queryRows } from '@packrat/api/db/queryRows';
import { getEnv } from '@packrat/api/utils/env-validation';
import { packItems, packs } from '@packrat/db/schema';
import { and, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';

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

/** The R2 key of an uploaded photo, tolerating names already prefixed with the owner. */
export function photoObjectKey({ ownerId, image }: { ownerId: string; image: string }): string {
  return image.startsWith(`${ownerId}-`) ? image : `${ownerId}-${image}`;
}

const CopiedPhotoRowSchema = z.object({
  source_owner: z.string(),
  source_image: z.string(),
  new_image: z.string(),
});

type Reader = Pick<ReturnType<typeof createDb>, 'select'>;

/** The outcome for an id that already names a pack: the caller's earlier copy, or someone else's. */
async function existingCopy({
  reader,
  newPackId,
  userId,
}: {
  reader: Reader;
  newPackId: string;
  userId: string;
}): Promise<DuplicatePackResult | null> {
  const [existing] = await reader
    .select({ userId: packs.userId })
    .from(packs)
    .where(eq(packs.id, newPackId))
    .limit(1);
  if (!existing) return null;
  return existing.userId === userId
    ? { ok: true, packId: newPackId, created: false }
    : { ok: false, reason: 'id_taken' };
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
  const replay = await existingCopy({
    reader: db.tag('packs.duplicate.existing'),
    newPackId,
    userId,
  });
  if (replay) return replay;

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
    if (!source) {
      // An overlapping request may have made this copy before the source went private.
      return (
        (await existingCopy({ reader: tx, newPackId, userId })) ?? {
          ok: false,
          reason: 'not_found',
        }
      );
    }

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
      return (
        (await existingCopy({ reader: tx, newPackId, userId })) ?? {
          ok: false,
          reason: 'id_taken',
        }
      );
    }

    // Template and gear links belong to the original owner, so the copy drops them.
    // An uploaded photo resolves under its item's owner, so each copied photo gets a
    // fresh file name that the copier owns; the objects are copied below.
    const copied = await tx.execute(sql`
      with src as (
        select
          pi.*,
          gen_random_uuid()::text as new_id,
          case
            when pi.image is not null and pi.image <> '' and pi.image not like '%://%'
              then gen_random_uuid()::text || '-' ||
                regexp_replace(pi.image, '^' || pi.user_id || '-', '')
            else pi.image
          end as new_image
        from ${packItems} pi
        where pi.pack_id = ${sourcePackId} and pi.deleted = false
      ), ins as (
        insert into ${packItems} (
          id, name, description, weight, weight_unit, quantity, category, consumable,
          worn, image, notes, pack_id, catalog_item_id, user_id, deleted,
          is_ai_generated, embedding, created_at, updated_at
        )
        select
          new_id, name, description, weight, weight_unit, quantity, category,
          consumable, worn, new_image, notes, ${newPackId}, catalog_item_id,
          ${userId}, false, is_ai_generated, embedding, ${now.toISOString()}::timestamp,
          ${now.toISOString()}::timestamp
        from src
        returning id
      )
      select user_id as source_owner, image as source_image, new_image
      from src
      where new_image is distinct from image
    `);

    // Inside the transaction on purpose: a failed copy rolls the pack back, so the
    // client's retry (same id) starts clean instead of finding a copy with broken photos.
    const { PACKRAT_BUCKET } = getEnv();
    for (const row of z.array(CopiedPhotoRowSchema).parse(queryRows(copied))) {
      const object = await PACKRAT_BUCKET.get(
        photoObjectKey({ ownerId: row.source_owner, image: row.source_image }),
      );
      // The source photo is already missing; the copy is no worse off without it.
      if (!object) continue;
      await PACKRAT_BUCKET.put(
        photoObjectKey({ ownerId: userId, image: row.new_image }),
        object.body,
        {
          httpMetadata: object.httpMetadata,
        },
      );
    }

    return { ok: true, packId: newPackId, created: true };
  });
}

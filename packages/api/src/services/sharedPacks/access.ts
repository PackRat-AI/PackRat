import { createDb } from '@packrat/api/db';
import { type PackMemberRole, packMembers, packs } from '@packrat/db/schema';
import { and, eq } from 'drizzle-orm';

/**
 * Who someone is to a pack. The owner is `packs.user_id`; editors and viewers
 * are `pack_members` rows. Null means no relationship: a public pack is still
 * readable, a private one is not. See docs/features/shared-packs.md.
 */
export type PackRole = 'owner' | PackMemberRole;

export function resolvePackRole({
  ownerId,
  memberRole,
  userId,
}: {
  ownerId: string;
  memberRole: PackMemberRole | null | undefined;
  userId: string;
}): PackRole | null {
  if (ownerId === userId) return 'owner';
  return memberRole ?? null;
}

/** Any member may read a pack; a public pack is readable by everyone signed in. */
export function canReadPack({ role, isPublic }: { role: PackRole | null; isPublic: boolean }) {
  return isPublic || role !== null;
}

/** Owners and editors add, change and delete items. Pack metadata stays the owner's. */
export function canEditPackItems(role: PackRole | null): boolean {
  return role === 'owner' || role === 'editor';
}

/** The owner always; editors only when the owner allows it. */
export function canInviteToPack({
  role,
  editorsCanInvite,
}: {
  role: PackRole | null;
  editorsCanInvite: boolean;
}): boolean {
  return role === 'owner' || (role === 'editor' && editorsCanInvite);
}

export type PackAccess = {
  pack: { id: string; userId: string; isPublic: boolean; name: string };
  role: PackRole | null;
};

/**
 * The pack (if it exists and is not deleted) and the caller's role on it, in
 * one query. Returns null for a missing or deleted pack.
 */
export async function getPackAccess({
  packId,
  userId,
}: {
  packId: string;
  userId: string;
}): Promise<PackAccess | null> {
  const db = createDb();
  const [row] = await db
    .tag('sharedPacks.getPackAccess')
    .select({
      id: packs.id,
      userId: packs.userId,
      isPublic: packs.isPublic,
      name: packs.name,
      memberRole: packMembers.role,
    })
    .from(packs)
    .leftJoin(packMembers, and(eq(packMembers.packId, packs.id), eq(packMembers.userId, userId)))
    .where(and(eq(packs.id, packId), eq(packs.deleted, false)))
    .limit(1);
  if (!row) return null;
  const { memberRole, ...pack } = row;
  return { pack, role: resolvePackRole({ ownerId: pack.userId, memberRole, userId }) };
}

/**
 * The caller's role on a pack whose owner is already known, without re-reading
 * the pack: the owner short-circuits, anyone else costs one indexed lookup.
 */
export async function getPackRole({
  packId,
  ownerId,
  userId,
}: {
  packId: string;
  ownerId: string;
  userId: string;
}): Promise<PackRole | null> {
  if (ownerId === userId) return 'owner';
  const db = createDb();
  const [row] = await db
    .tag('sharedPacks.getMemberRole')
    .select({ role: packMembers.role })
    .from(packMembers)
    .where(and(eq(packMembers.packId, packId), eq(packMembers.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

/**
 * Stamps a change on the pack: bumps `updatedAt` and records who made it, so
 * shared-pack members see what changed last and by whom.
 */
export async function recordPackChange({ packId, userId }: { packId: string; userId: string }) {
  const db = createDb();
  await db
    .tag('packs.recordChange')
    .update(packs)
    .set({ updatedAt: new Date(), lastChangedByUserId: userId })
    .where(eq(packs.id, packId));
}

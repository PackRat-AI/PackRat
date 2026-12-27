import { createDb } from '@packrat/api/db';
import { computePackWeights } from '@packrat/api/utils/compute-pack';
import { sendEmail } from '@packrat/api/utils/email';
import { getEnv } from '@packrat/api/utils/env-validation';
import { captureApiException } from '@packrat/api/utils/sentry';
import {
  type PackItem,
  type PackMemberRole,
  packInvites,
  packItems,
  packMembers,
  packSharing,
  packs,
  users,
} from '@packrat/db/schema';
import type {
  MyPackInvite,
  PackMembersResponse,
  SharedPackCard,
  SharedPackMember,
  SharedPackPerson,
  SharedPacksScope,
} from '@packrat/schemas/sharedPacks';
import { and, asc, count, desc, eq, exists, inArray, or, sql } from 'drizzle-orm';
import type { PushPayload } from '../push/pushPayload';
import { pushToUser } from '../push/pushToUser';
import { canInviteToPack, getPackAccess, type PackAccess, type PackRole } from './access';
import { acceptedPush, invitedPush, inviteEmail, joinUrlFor, removedPush } from './messages';

const BASE64_PLUS = /\+/g;
const BASE64_SLASH = /\//g;
const BASE64_PADDING = /=+$/;
const FALLBACK_NAME = 'A PackRat member';

/** A refusal the route turns into a response; anything else propagates to `.onError`. */
export class SharedPackError extends Error {
  readonly httpStatus: 400 | 403 | 404 | 409;
  readonly code: string;

  constructor({
    message,
    httpStatus,
    code,
  }: {
    message: string;
    httpStatus: 400 | 403 | 404 | 409;
    code: string;
  }) {
    super(message);
    this.name = 'SharedPackError';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

const packNotFound = () =>
  new SharedPackError({ message: 'Pack not found', httpStatus: 404, code: 'PACK_NOT_FOUND' });
const ownerOnly = () =>
  new SharedPackError({
    message: 'Only the pack owner can do that.',
    httpStatus: 403,
    code: 'OWNER_ONLY',
  });

/** Something to deliver once the response is out. Failures never fail the request. */
export type SharedPackNotification =
  | { kind: 'push'; userId: string; payload: PushPayload }
  | { kind: 'email'; to: string; subject: string; html: string; text: string };

export type WithNotifications<T> = T & { notifications: SharedPackNotification[] };

/** 24 random bytes, base64url: unguessable and short enough to paste. */
export function generateJoinToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replace(BASE64_PLUS, '-')
    .replace(BASE64_SLASH, '_')
    .replace(BASE64_PADDING, '');
}

type UserForPerson = {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
  image: string | null;
};

const personColumns = Object.freeze({
  id: users.id,
  name: users.name,
  firstName: users.firstName,
  lastName: users.lastName,
  avatarUrl: users.avatarUrl,
  image: users.image,
});

export function displayNameOf(user: Omit<UserForPerson, 'id' | 'avatarUrl' | 'image'>): string {
  const full = [user.firstName, user.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return user.name?.trim() || full || FALLBACK_NAME;
}

export function personOf(user: UserForPerson): SharedPackPerson {
  return { userId: user.id, name: displayNameOf(user), avatarUrl: user.avatarUrl ?? user.image };
}

async function loadPeople(ids: string[]): Promise<Map<string, UserForPerson>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const db = createDb();
  const rows = await db
    .tag('sharedPacks.loadPeople')
    .select(personColumns)
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((row) => [row.id, row]));
}

async function loadPerson(id: string): Promise<UserForPerson | null> {
  return (await loadPeople([id])).get(id) ?? null;
}

const nameFrom = ({ people, id }: { people: Map<string, UserForPerson>; id: string }) => {
  const person = people.get(id);
  return person ? displayNameOf(person) : FALLBACK_NAME;
};

// ── Shared Packs screen ──────────────────────────────────────────────────────

export type SharedPackRow = {
  id: string;
  name: string;
  category: string;
  image: string | null;
  userId: string;
  updatedAt: Date;
  lastChangedByUserId: string | null;
  lastViewedAt: Date | null;
  myRole: PackRole;
};

type MemberRow = UserForPerson & { packId: string; role: PackMemberRole };
type WeightRow = {
  packId: string;
  weight: number;
  weightUnit: PackItem['weightUnit'];
  quantity: number;
  consumable: boolean;
  worn: boolean;
};

/**
 * A change shows as unseen when someone else made it after the viewer last
 * opened the pack. Changes from before shared packs (no author) never do.
 */
export function hasUnseenChanges({
  updatedAt,
  lastChangedByUserId,
  lastViewedAt,
  userId,
}: {
  updatedAt: Date;
  lastChangedByUserId: string | null;
  lastViewedAt: Date | null;
  userId: string;
}): boolean {
  if (!lastChangedByUserId || lastChangedByUserId === userId) return false;
  return lastViewedAt === null || updatedAt > lastViewedAt;
}

/** Assembles the cards, most recently changed first. Pure, so the rules are testable. */
export function buildSharedPackCards({
  rows,
  members,
  items,
  people,
  userId,
}: {
  rows: SharedPackRow[];
  members: MemberRow[];
  items: WeightRow[];
  people: Map<string, UserForPerson>;
  userId: string;
}): SharedPackCard[] {
  const membersByPack = new Map<string, SharedPackMember[]>();
  for (const member of members) {
    const list = membersByPack.get(member.packId) ?? [];
    list.push({ ...personOf(member), role: member.role });
    membersByPack.set(member.packId, list);
  }
  const itemsByPack = new Map<string, WeightRow[]>();
  for (const item of items) {
    const list = itemsByPack.get(item.packId) ?? [];
    list.push(item);
    itemsByPack.set(item.packId, list);
  }

  return [...rows]
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .map((row) => {
      const packMembersList = membersByPack.get(row.id) ?? [];
      const packItemsList = itemsByPack.get(row.id) ?? [];
      const { totalWeight } = computePackWeights({
        pack: { id: row.id, items: packItemsList },
      });
      const owner = people.get(row.userId);
      return {
        id: row.id,
        name: row.name,
        category: row.category,
        image: row.image,
        owner: owner
          ? personOf(owner)
          : { userId: row.userId, name: FALLBACK_NAME, avatarUrl: null },
        members: packMembersList,
        memberCount: packMembersList.length,
        itemCount: packItemsList.length,
        totalWeight,
        weightUnit: 'g' as const,
        updatedAt: row.updatedAt.toISOString(),
        lastChangedBy: row.lastChangedByUserId
          ? {
              userId: row.lastChangedByUserId,
              name: nameFrom({ people, id: row.lastChangedByUserId }),
            }
          : null,
        hasUnseenChanges: hasUnseenChanges({ ...row, userId }),
        myRole: row.myRole,
      };
    });
}

const sharedPackColumns = Object.freeze({
  id: packs.id,
  name: packs.name,
  category: packs.category,
  image: packs.image,
  userId: packs.userId,
  updatedAt: packs.updatedAt,
  lastChangedByUserId: packs.lastChangedByUserId,
});

async function listSharedPackRows({
  userId,
  scope,
}: {
  userId: string;
  scope: SharedPacksScope;
}): Promise<SharedPackRow[]> {
  const db = createDb();
  if (scope === 'with-me') {
    const rows = await db
      .tag('sharedPacks.listWithMe')
      .select({
        ...sharedPackColumns,
        role: packMembers.role,
        lastViewedAt: packMembers.lastViewedAt,
      })
      .from(packMembers)
      .innerJoin(packs, eq(packs.id, packMembers.packId))
      .where(and(eq(packMembers.userId, userId), eq(packs.deleted, false)));
    return rows.map(({ role, ...row }) => ({ ...row, myRole: role }));
  }

  const hasMember = exists(
    db.select({ one: sql`1` }).from(packMembers).where(eq(packMembers.packId, packs.id)),
  );
  const hasPendingInvite = exists(
    db
      .select({ one: sql`1` })
      .from(packInvites)
      .where(and(eq(packInvites.packId, packs.id), eq(packInvites.status, 'pending'))),
  );
  const rows = await db
    .tag('sharedPacks.listByMe')
    .select({ ...sharedPackColumns, lastViewedAt: packSharing.ownerLastViewedAt })
    .from(packs)
    .leftJoin(packSharing, eq(packSharing.packId, packs.id))
    .where(
      and(eq(packs.userId, userId), eq(packs.deleted, false), or(hasMember, hasPendingInvite)),
    );
  return rows.map((row) => ({ ...row, myRole: 'owner' as const }));
}

export async function listSharedPacks({
  userId,
  scope,
}: {
  userId: string;
  scope: SharedPacksScope;
}): Promise<SharedPackCard[]> {
  const rows = await listSharedPackRows({ userId, scope });
  if (rows.length === 0) return [];
  const packIds = rows.map((row) => row.id);
  const db = createDb();

  const [members, items] = await Promise.all([
    db
      .tag('sharedPacks.listMembersForCards')
      .select({ ...personColumns, packId: packMembers.packId, role: packMembers.role })
      .from(packMembers)
      .innerJoin(users, eq(users.id, packMembers.userId))
      .where(inArray(packMembers.packId, packIds))
      .orderBy(asc(packMembers.createdAt)),
    db
      .tag('sharedPacks.listItemWeights')
      .select({
        packId: packItems.packId,
        weight: packItems.weight,
        weightUnit: packItems.weightUnit,
        quantity: packItems.quantity,
        consumable: packItems.consumable,
        worn: packItems.worn,
      })
      .from(packItems)
      .where(and(inArray(packItems.packId, packIds), eq(packItems.deleted, false))),
  ]);

  const people = await loadPeople(
    rows.flatMap((row) =>
      row.lastChangedByUserId ? [row.userId, row.lastChangedByUserId] : [row.userId],
    ),
  );
  return buildSharedPackCards({ rows, members, items, people, userId });
}

// ── Invites addressed to me ──────────────────────────────────────────────────

const addressedTo = ({ userId, email }: { userId: string; email: string }) =>
  or(eq(packInvites.invitedUserId, userId), eq(packInvites.email, email.trim().toLowerCase()));

export async function listMyInvites({
  userId,
  email,
}: {
  userId: string;
  email: string;
}): Promise<MyPackInvite[]> {
  const db = createDb();
  const rows = await db
    .tag('sharedPacks.listMyInvites')
    .select({
      id: packInvites.id,
      role: packInvites.role,
      createdAt: packInvites.createdAt,
      packId: packs.id,
      packName: packs.name,
      inviter: personColumns,
    })
    .from(packInvites)
    .innerJoin(packs, eq(packs.id, packInvites.packId))
    .innerJoin(users, eq(users.id, packInvites.invitedByUserId))
    .where(
      and(
        eq(packInvites.status, 'pending'),
        eq(packs.deleted, false),
        addressedTo({ userId, email }),
      ),
    )
    .orderBy(desc(packInvites.createdAt));
  if (rows.length === 0) return [];

  const counts = await db
    .tag('sharedPacks.countInviteItems')
    .select({ packId: packItems.packId, itemCount: count() })
    .from(packItems)
    .where(
      and(
        inArray(
          packItems.packId,
          rows.map((row) => row.packId),
        ),
        eq(packItems.deleted, false),
      ),
    )
    .groupBy(packItems.packId);
  const countByPack = new Map(counts.map((row) => [row.packId, Number(row.itemCount)]));

  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    pack: { id: row.packId, name: row.packName, itemCount: countByPack.get(row.packId) ?? 0 },
    invitedBy: personOf(row.inviter),
  }));
}

/**
 * Adds someone to a pack and returns the role they now hold. Joining twice is
 * a no-op that keeps the role they already had.
 */
async function addMember({
  packId,
  userId,
  role,
}: {
  packId: string;
  userId: string;
  role: PackMemberRole;
}): Promise<{ role: PackMemberRole; added: boolean }> {
  const db = createDb();
  const [inserted] = await db
    .tag('sharedPacks.addMember')
    .insert(packMembers)
    .values({ id: crypto.randomUUID(), packId, userId, role })
    .onConflictDoNothing({ target: [packMembers.packId, packMembers.userId] })
    .returning();
  if (inserted) return { role: inserted.role, added: true };
  const [existing] = await db
    .tag('sharedPacks.getMemberRole')
    .select({ role: packMembers.role })
    .from(packMembers)
    .where(and(eq(packMembers.packId, packId), eq(packMembers.userId, userId)))
    .limit(1);
  return { role: existing?.role ?? role, added: false };
}

type InviteForResponse = {
  id: string;
  packId: string;
  role: PackMemberRole;
  invitedByUserId: string;
  packOwnerId: string;
  packName: string;
};

const inviteForResponseColumns = Object.freeze({
  id: packInvites.id,
  packId: packInvites.packId,
  role: packInvites.role,
  invitedByUserId: packInvites.invitedByUserId,
  packOwnerId: packs.userId,
  packName: packs.name,
});

/**
 * Moves a pending invite to its answer. Only one caller can win: the update is
 * conditional on the invite still being pending, and the return value says
 * whether this call was the one that changed it.
 */
async function markInvite({
  inviteId,
  status,
  userId,
}: {
  inviteId: string;
  status: 'accepted' | 'declined';
  userId: string;
}): Promise<boolean> {
  const db = createDb();
  const claimed = await db
    .tag('sharedPacks.respondToInvite')
    .update(packInvites)
    .set({ status, respondedAt: new Date(), invitedUserId: userId })
    .where(and(eq(packInvites.id, inviteId), eq(packInvites.status, 'pending')))
    .returning();
  return claimed.length > 0;
}

/**
 * Claims a pending invite and joins its pack in one transaction. The claim only
 * lands while the invite is still pending, so when two people open the same
 * link at once one of them gets in. If adding the member fails, the claim rolls
 * back with it: the invite stays pending, and a Stop Sharing that ran meanwhile
 * still cancels it. Returns null when someone else's claim landed first.
 */
async function claimInviteAndJoin({
  invite,
  userId,
}: {
  invite: InviteForResponse;
  userId: string;
}): Promise<{ role: PackMemberRole; added: boolean } | null> {
  const db = createDb();
  return db.transaction(async (tx) => {
    const claimed = await tx
      .update(packInvites)
      .set({ status: 'accepted', respondedAt: new Date(), invitedUserId: userId })
      .where(and(eq(packInvites.id, invite.id), eq(packInvites.status, 'pending')))
      .returning();
    if (claimed.length === 0) return null;

    const [inserted] = await tx
      .insert(packMembers)
      .values({ id: crypto.randomUUID(), packId: invite.packId, userId, role: invite.role })
      .onConflictDoNothing({ target: [packMembers.packId, packMembers.userId] })
      .returning();
    if (inserted) return { role: inserted.role, added: true };
    const [existing] = await tx
      .select({ role: packMembers.role })
      .from(packMembers)
      .where(and(eq(packMembers.packId, invite.packId), eq(packMembers.userId, userId)))
      .limit(1);
    return { role: existing?.role ?? invite.role, added: false };
  });
}

const joinLinkGone = () =>
  new SharedPackError({
    message: 'This link no longer works.',
    httpStatus: 404,
    code: 'JOIN_LINK_NOT_FOUND',
  });

const inviteGone = () =>
  new SharedPackError({
    message: 'This invite is no longer available.',
    httpStatus: 404,
    code: 'INVITE_NOT_FOUND',
  });

/** Claims the invite, joins its pack and tells the inviter. */
async function acceptResolvedInvite({
  invite,
  userId,
  gone,
}: {
  invite: InviteForResponse;
  userId: string;
  /** The refusal to give when someone else's claim landed first. */
  gone: () => SharedPackError;
}): Promise<WithNotifications<{ packId: string; role: PackRole }>> {
  if (invite.packOwnerId === userId) {
    await markInvite({ inviteId: invite.id, status: 'accepted', userId });
    return { packId: invite.packId, role: 'owner', notifications: [] };
  }
  const joined = await claimInviteAndJoin({ invite, userId });
  if (!joined) throw gone();
  const { role, added } = joined;

  const notifications: SharedPackNotification[] = [];
  if (added && invite.invitedByUserId !== userId) {
    const me = await loadPerson(userId);
    notifications.push({
      kind: 'push',
      userId: invite.invitedByUserId,
      payload: {
        alert: acceptedPush({
          memberName: me ? displayNameOf(me) : FALLBACK_NAME,
          packName: invite.packName,
          role,
        }),
        packId: invite.packId,
        sharedPackEvent: 'accepted',
      },
    });
  }
  return { packId: invite.packId, role, notifications };
}

async function findMyPendingInvite({
  inviteId,
  userId,
  email,
}: {
  inviteId: string;
  userId: string;
  email: string;
}): Promise<InviteForResponse> {
  const db = createDb();
  const [invite] = await db
    .tag('sharedPacks.findMyInvite')
    .select(inviteForResponseColumns)
    .from(packInvites)
    .innerJoin(packs, eq(packs.id, packInvites.packId))
    .where(
      and(
        eq(packInvites.id, inviteId),
        eq(packInvites.status, 'pending'),
        eq(packs.deleted, false),
        addressedTo({ userId, email }),
      ),
    )
    .limit(1);
  if (!invite) throw inviteGone();
  return invite;
}

export async function acceptInvite(args: {
  inviteId: string;
  userId: string;
  email: string;
}): Promise<WithNotifications<{ packId: string }>> {
  const invite = await findMyPendingInvite(args);
  const { packId, notifications } = await acceptResolvedInvite({
    invite,
    userId: args.userId,
    gone: inviteGone,
  });
  return { packId, notifications };
}

export async function declineInvite(args: {
  inviteId: string;
  userId: string;
  email: string;
}): Promise<void> {
  const invite = await findMyPendingInvite(args);
  // A decline that loses to an accept that landed first is not a decline.
  if (!(await markInvite({ inviteId: invite.id, status: 'declined', userId: args.userId }))) {
    throw inviteGone();
  }
}

/**
 * Opens a join link: a pack's invite link (anyone signed in joins with the
 * link's role) or a single-use emailed invite. Joining a pack you are already
 * in, or own, returns your current role.
 */
export async function joinWithToken({
  token,
  userId,
}: {
  token: string;
  userId: string;
}): Promise<WithNotifications<{ packId: string; role: PackRole }>> {
  const db = createDb();
  const [link] = await db
    .tag('sharedPacks.findInviteLink')
    .select({
      packId: packSharing.packId,
      role: packSharing.inviteLinkRole,
      ownerId: packs.userId,
    })
    .from(packSharing)
    .innerJoin(packs, eq(packs.id, packSharing.packId))
    .where(and(eq(packSharing.inviteToken, token), eq(packs.deleted, false)))
    .limit(1);

  if (link) {
    if (link.ownerId === userId) return { packId: link.packId, role: 'owner', notifications: [] };
    const { role } = await addMember({ packId: link.packId, userId, role: link.role });
    return { packId: link.packId, role, notifications: [] };
  }

  const [invite] = await db
    .tag('sharedPacks.findInviteByToken')
    .select(inviteForResponseColumns)
    .from(packInvites)
    .innerJoin(packs, eq(packs.id, packInvites.packId))
    .where(
      and(
        eq(packInvites.token, token),
        eq(packInvites.status, 'pending'),
        eq(packs.deleted, false),
      ),
    )
    .limit(1);
  if (!invite) throw joinLinkGone();
  return acceptResolvedInvite({ invite, userId, gone: joinLinkGone });
}

// ── Members sheet ────────────────────────────────────────────────────────────

async function requireAccess({
  packId,
  userId,
}: {
  packId: string;
  userId: string;
}): Promise<PackAccess & { role: PackRole }> {
  const access = await getPackAccess({ packId, userId });
  // A pack you are not in reads as missing, public or not: its members are not public.
  if (!access || access.role === null) throw packNotFound();
  return { ...access, role: access.role };
}

async function requireOwner(args: { packId: string; userId: string }) {
  const access = await requireAccess(args);
  if (access.role !== 'owner') throw ownerOnly();
  return access;
}

async function getSharingSettings(packId: string) {
  const db = createDb();
  const [row] = await db
    .tag('sharedPacks.getSharing')
    .select({
      inviteToken: packSharing.inviteToken,
      inviteLinkRole: packSharing.inviteLinkRole,
      editorsCanInvite: packSharing.editorsCanInvite,
    })
    .from(packSharing)
    .where(eq(packSharing.packId, packId))
    .limit(1);
  return row ?? { inviteToken: null, inviteLinkRole: 'viewer' as const, editorsCanInvite: false };
}

async function requireInviter(args: { packId: string; userId: string }) {
  const access = await requireAccess(args);
  const sharing = await getSharingSettings(args.packId);
  if (!canInviteToPack({ role: access.role, editorsCanInvite: sharing.editorsCanInvite })) {
    throw new SharedPackError({
      message: 'Only the pack owner can invite people to this pack.',
      httpStatus: 403,
      code: 'CANNOT_INVITE',
    });
  }
  return { ...access, sharing };
}

export async function getPackMembers({
  packId,
  userId,
}: {
  packId: string;
  userId: string;
}): Promise<PackMembersResponse> {
  const access = await requireAccess({ packId, userId });
  const sharing = await getSharingSettings(packId);
  const db = createDb();

  const [members, owner] = await Promise.all([
    db
      .tag('sharedPacks.listMembers')
      .select({ ...personColumns, role: packMembers.role })
      .from(packMembers)
      .innerJoin(users, eq(users.id, packMembers.userId))
      .where(eq(packMembers.packId, packId))
      .orderBy(asc(packMembers.createdAt)),
    loadPerson(access.pack.userId),
  ]);

  const canInvite = canInviteToPack({
    role: access.role,
    editorsCanInvite: sharing.editorsCanInvite,
  });
  const pendingInvites = canInvite
    ? await db
        .tag('sharedPacks.listPendingInvites')
        .select({
          id: packInvites.id,
          email: packInvites.email,
          role: packInvites.role,
          createdAt: packInvites.createdAt,
        })
        .from(packInvites)
        .where(and(eq(packInvites.packId, packId), eq(packInvites.status, 'pending')))
        .orderBy(asc(packInvites.createdAt))
    : [];

  return {
    owner: owner
      ? personOf(owner)
      : { userId: access.pack.userId, name: FALLBACK_NAME, avatarUrl: null },
    members: members.map((member) => ({ ...personOf(member), role: member.role })),
    pendingInvites: pendingInvites.map((invite) => ({
      ...invite,
      createdAt: invite.createdAt.toISOString(),
    })),
    inviteLink:
      canInvite && sharing.inviteToken
        ? { url: joinUrlFor(sharing.inviteToken), role: sharing.inviteLinkRole }
        : null,
    editorsCanInvite: sharing.editorsCanInvite,
    myRole: access.role,
  };
}

export async function createInvite({
  packId,
  userId,
  email,
  role,
}: {
  packId: string;
  userId: string;
  email: string;
  role: PackMemberRole;
}): Promise<
  WithNotifications<{
    id: string;
    email: string;
    role: PackMemberRole;
    createdAt: string;
    hasAccount: boolean;
  }>
> {
  const access = await requireInviter({ packId, userId });
  const address = email.trim().toLowerCase();
  const db = createDb();

  const [target] = await db
    .tag('sharedPacks.findUserByEmail')
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, address))
    .limit(1);

  if (target) {
    if (target.id === userId) {
      throw new SharedPackError({
        message: "You can't invite yourself.",
        httpStatus: 409,
        code: 'CANNOT_INVITE_SELF',
      });
    }
    if (target.id === access.pack.userId) {
      throw new SharedPackError({
        message: 'That person owns this pack.',
        httpStatus: 409,
        code: 'ALREADY_OWNER',
      });
    }
    const [existing] = await db
      .tag('sharedPacks.getMemberRole')
      .select({ role: packMembers.role })
      .from(packMembers)
      .where(and(eq(packMembers.packId, packId), eq(packMembers.userId, target.id)))
      .limit(1);
    if (existing) {
      throw new SharedPackError({
        message: 'That person is already in this pack.',
        httpStatus: 409,
        code: 'ALREADY_MEMBER',
      });
    }
  }

  // The partial unique index allows one pending invite per address per pack.
  const token = generateJoinToken();
  const [invite] = await db
    .tag('sharedPacks.createInvite')
    .insert(packInvites)
    .values({
      id: crypto.randomUUID(),
      packId,
      email: address,
      invitedUserId: target?.id ?? null,
      role,
      invitedByUserId: userId,
      token,
    })
    .onConflictDoNothing()
    .returning();
  if (!invite) {
    throw new SharedPackError({
      message: 'That address already has an invite waiting.',
      httpStatus: 409,
      code: 'ALREADY_INVITED',
    });
  }

  const inviter = await loadPerson(userId);
  const inviterName = inviter ? displayNameOf(inviter) : FALLBACK_NAME;
  const notification: SharedPackNotification = target
    ? {
        kind: 'push',
        userId: target.id,
        payload: {
          alert: invitedPush({ inviterName, packName: access.pack.name }),
          packId,
          sharedPackEvent: 'invited',
        },
      }
    : {
        kind: 'email',
        to: address,
        ...inviteEmail({
          inviterName,
          packName: access.pack.name,
          role,
          url: joinUrlFor(token),
        }),
      };

  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    createdAt: invite.createdAt.toISOString(),
    hasAccount: Boolean(target),
    notifications: [notification],
  };
}

export async function cancelInvite({
  packId,
  inviteId,
  userId,
}: {
  packId: string;
  inviteId: string;
  userId: string;
}): Promise<void> {
  await requireInviter({ packId, userId });
  const db = createDb();
  const [cancelled] = await db
    .tag('sharedPacks.cancelInvite')
    .update(packInvites)
    .set({ status: 'cancelled', respondedAt: new Date() })
    .where(
      and(
        eq(packInvites.id, inviteId),
        eq(packInvites.packId, packId),
        eq(packInvites.status, 'pending'),
      ),
    )
    .returning();
  if (!cancelled) {
    throw new SharedPackError({
      message: 'This invite is no longer pending.',
      httpStatus: 404,
      code: 'INVITE_NOT_FOUND',
    });
  }
}

/** Creates the invite link, or replaces it so the old one stops working. */
export async function resetInviteLink({
  packId,
  userId,
  role,
}: {
  packId: string;
  userId: string;
  role: PackMemberRole;
}): Promise<{ url: string; role: PackMemberRole }> {
  await requireOwner({ packId, userId });
  const token = generateJoinToken();
  const now = new Date();
  const db = createDb();
  await db
    .tag('sharedPacks.resetInviteLink')
    .insert(packSharing)
    .values({ packId, inviteToken: token, inviteLinkRole: role })
    .onConflictDoUpdate({
      target: packSharing.packId,
      set: { inviteToken: token, inviteLinkRole: role, updatedAt: now },
    });
  return { url: joinUrlFor(token), role };
}

export async function disableInviteLink({
  packId,
  userId,
}: {
  packId: string;
  userId: string;
}): Promise<void> {
  await requireOwner({ packId, userId });
  const db = createDb();
  await db
    .tag('sharedPacks.disableInviteLink')
    .update(packSharing)
    .set({ inviteToken: null, updatedAt: new Date() })
    .where(eq(packSharing.packId, packId));
}

export async function updateMemberRole({
  packId,
  userId,
  memberUserId,
  role,
}: {
  packId: string;
  userId: string;
  memberUserId: string;
  role: PackMemberRole;
}): Promise<{ userId: string; role: PackMemberRole }> {
  await requireOwner({ packId, userId });
  const db = createDb();
  const [updated] = await db
    .tag('sharedPacks.updateMemberRole')
    .update(packMembers)
    .set({ role, updatedAt: new Date() })
    .where(and(eq(packMembers.packId, packId), eq(packMembers.userId, memberUserId)))
    .returning();
  if (!updated) {
    throw new SharedPackError({
      message: 'That person is not in this pack.',
      httpStatus: 404,
      code: 'MEMBER_NOT_FOUND',
    });
  }
  return { userId: updated.userId, role: updated.role };
}

function removedNotifications({
  memberIds,
  ownerName,
  packId,
  packName,
}: {
  memberIds: string[];
  ownerName: string;
  packId: string;
  packName: string;
}): SharedPackNotification[] {
  return memberIds.map((memberId) => ({
    kind: 'push',
    userId: memberId,
    payload: {
      alert: removedPush({ ownerName, packName }),
      packId,
      sharedPackEvent: 'removed',
    },
  }));
}

/**
 * The owner removes anyone; a member removes only themselves, which is
 * leaving. The owner cannot leave their own pack.
 */
export async function removeMember({
  packId,
  userId,
  memberUserId,
}: {
  packId: string;
  userId: string;
  memberUserId: string;
}): Promise<WithNotifications<{ left: boolean }>> {
  const access = await requireAccess({ packId, userId });
  const isOwner = access.role === 'owner';
  if (memberUserId === access.pack.userId) {
    throw new SharedPackError({
      message: "The owner can't leave their own pack.",
      httpStatus: 400,
      code: 'OWNER_CANNOT_LEAVE',
    });
  }
  if (!isOwner && memberUserId !== userId) throw ownerOnly();

  const db = createDb();
  const [removed] = await db
    .tag('sharedPacks.removeMember')
    .delete(packMembers)
    .where(and(eq(packMembers.packId, packId), eq(packMembers.userId, memberUserId)))
    .returning();
  if (!removed) {
    throw new SharedPackError({
      message: 'That person is not in this pack.',
      httpStatus: 404,
      code: 'MEMBER_NOT_FOUND',
    });
  }

  if (!isOwner) return { left: true, notifications: [] };
  const owner = await loadPerson(userId);
  return {
    left: false,
    notifications: removedNotifications({
      memberIds: [removed.userId],
      ownerName: owner ? displayNameOf(owner) : FALLBACK_NAME,
      packId,
      packName: access.pack.name,
    }),
  };
}

export async function updateSharingSettings({
  packId,
  userId,
  editorsCanInvite,
}: {
  packId: string;
  userId: string;
  editorsCanInvite: boolean;
}): Promise<{ editorsCanInvite: boolean }> {
  await requireOwner({ packId, userId });
  const db = createDb();
  await db
    .tag('sharedPacks.updateSharing')
    .insert(packSharing)
    .values({ packId, editorsCanInvite })
    .onConflictDoUpdate({
      target: packSharing.packId,
      set: { editorsCanInvite, updatedAt: new Date() },
    });
  return { editorsCanInvite };
}

/** Removes every member, cancels every pending invite and turns the link off. */
export async function stopSharing({
  packId,
  userId,
}: {
  packId: string;
  userId: string;
}): Promise<WithNotifications<{ removedCount: number }>> {
  const access = await requireOwner({ packId, userId });
  const db = createDb();
  const now = new Date();

  // One transaction, link first: a failure part way rolls everything back, so
  // the link and pending invites can never outlive the members they let in.
  const removed = await db.transaction(async (tx) => {
    await tx
      .update(packSharing)
      .set({ inviteToken: null, updatedAt: now })
      .where(eq(packSharing.packId, packId));
    await tx
      .update(packInvites)
      .set({ status: 'cancelled', respondedAt: now })
      .where(and(eq(packInvites.packId, packId), eq(packInvites.status, 'pending')));
    return tx.delete(packMembers).where(eq(packMembers.packId, packId)).returning();
  });

  if (removed.length === 0) return { removedCount: 0, notifications: [] };
  const owner = await loadPerson(userId);
  return {
    removedCount: removed.length,
    notifications: removedNotifications({
      memberIds: removed.map((row) => row.userId),
      ownerName: owner ? displayNameOf(owner) : FALLBACK_NAME,
      packId,
      packName: access.pack.name,
    }),
  };
}

/** Records that the caller opened the pack, clearing its unseen-changes dot. */
export async function markPackViewed({
  packId,
  userId,
}: {
  packId: string;
  userId: string;
}): Promise<void> {
  const access = await requireAccess({ packId, userId });
  const now = new Date();
  const db = createDb();
  if (access.role === 'owner') {
    await db
      .tag('sharedPacks.markViewedOwner')
      .insert(packSharing)
      .values({ packId, ownerLastViewedAt: now })
      .onConflictDoUpdate({ target: packSharing.packId, set: { ownerLastViewedAt: now } });
    return;
  }
  await db
    .tag('sharedPacks.markViewedMember')
    .update(packMembers)
    .set({ lastViewedAt: now })
    .where(and(eq(packMembers.packId, packId), eq(packMembers.userId, userId)));
}

// ── Delivery and account deletion ────────────────────────────────────────────

/** Sends each notification; a failure is reported and skipped, never thrown. */
export async function deliverSharedPackNotifications(
  notifications: SharedPackNotification[],
): Promise<void> {
  if (notifications.length === 0) return;
  const env = getEnv();
  const db = createDb();
  for (const notification of notifications) {
    try {
      if (notification.kind === 'push') {
        await pushToUser({
          env,
          db,
          userId: notification.userId,
          payload: notification.payload,
          operation: 'sharedPacks.push',
          extra: { userId: notification.userId },
        });
      } else {
        await sendEmail({
          to: notification.to,
          subject: notification.subject,
          html: notification.html,
          text: notification.text,
        });
      }
    } catch (error) {
      captureApiException({
        error,
        operation: `sharedPacks.deliver.${notification.kind}`,
        tags: { feature: 'sharedPacks' },
      });
    }
  }
}

/**
 * Hands items a user added to other people's packs over to each pack's owner,
 * so deleting that account leaves the shared pack's gear in place instead of
 * failing on the `pack_items.user_id` reference.
 */
export async function releasePackItemsAddedToOthersPacks(userId: string): Promise<void> {
  const db = createDb();
  await db
    .tag('sharedPacks.releaseItemAuthorship')
    .update(packItems)
    .set({ userId: sql`${packs.userId}` })
    .from(packs)
    .where(
      and(
        eq(packItems.packId, packs.id),
        eq(packItems.userId, userId),
        sql`${packs.userId} <> ${userId}`,
      ),
    );
}

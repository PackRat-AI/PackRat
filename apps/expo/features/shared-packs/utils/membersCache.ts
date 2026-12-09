import type {
  MyPackInvite,
  PackMemberRole,
  PackMembersResponse,
  PendingPackInvite,
  SharedPackCard,
} from '../types';

/**
 * Pure updates the members sheet applies to cached query data before the server answers, so a
 * change shows the moment it is made. Each returns new data and never mutates its input.
 */

export function withMemberRole(
  data: PackMembersResponse,
  { userId, role }: { userId: string; role: PackMemberRole },
): PackMembersResponse {
  return {
    ...data,
    members: data.members.map((member) =>
      member.userId === userId ? { ...member, role } : member,
    ),
  };
}

export function withoutMember(data: PackMembersResponse, userId: string): PackMembersResponse {
  return { ...data, members: data.members.filter((member) => member.userId !== userId) };
}

export function withoutPendingInvite(
  data: PackMembersResponse,
  inviteId: string,
): PackMembersResponse {
  return {
    ...data,
    pendingInvites: data.pendingInvites.filter((invite) => invite.id !== inviteId),
  };
}

/** Adds a pending invite, replacing any already waiting for the same address. */
export function withPendingInvite(
  data: PackMembersResponse,
  invite: PendingPackInvite,
): PackMembersResponse {
  return {
    ...data,
    pendingInvites: [
      ...data.pendingInvites.filter((existing) => existing.email !== invite.email),
      invite,
    ],
  };
}

/** The placeholder id an invite carries until the server returns the real one. */
export function optimisticInviteId(email: string): string {
  return `optimistic-invite:${email}`;
}

export function isOptimisticInviteId(id: string): boolean {
  return id.startsWith('optimistic-invite:');
}

export function withEditorsCanInvite(
  data: PackMembersResponse,
  editorsCanInvite: boolean,
): PackMembersResponse {
  return { ...data, editorsCanInvite };
}

/**
 * A created or reset link. The server issues a new URL, so until it answers the link keeps the
 * old URL (or none) and callers hold Copy and Send.
 */
export function withInviteLinkRole(
  data: PackMembersResponse,
  role: PackMemberRole,
): PackMembersResponse {
  return { ...data, inviteLink: { url: data.inviteLink?.url ?? '', role } };
}

export function withoutInviteLink(data: PackMembersResponse): PackMembersResponse {
  return { ...data, inviteLink: null };
}

/** Stop sharing: nobody else in the pack, no invites waiting, no link. */
export function unshared(data: PackMembersResponse): PackMembersResponse {
  return { ...data, members: [], pendingInvites: [], inviteLink: null };
}

export function withoutSharedPack<T extends Pick<SharedPackCard, 'id'>>(
  packs: readonly T[],
  packId: string,
): T[] {
  return packs.filter((pack) => pack.id !== packId);
}

export function withoutMyInvite<T extends Pick<MyPackInvite, 'id'>>(
  invites: readonly T[],
  inviteId: string,
): T[] {
  return invites.filter((invite) => invite.id !== inviteId);
}

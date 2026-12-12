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

export function withMemberRole({
  data,
  userId,
  role,
}: {
  data: PackMembersResponse;
  userId: string;
  role: PackMemberRole;
}): PackMembersResponse {
  return {
    ...data,
    members: data.members.map((member) =>
      member.userId === userId ? { ...member, role } : member,
    ),
  };
}

export function withoutMember({
  data,
  userId,
}: {
  data: PackMembersResponse;
  userId: string;
}): PackMembersResponse {
  return { ...data, members: data.members.filter((member) => member.userId !== userId) };
}

export function withoutPendingInvite({
  data,
  inviteId,
}: {
  data: PackMembersResponse;
  inviteId: string;
}): PackMembersResponse {
  return {
    ...data,
    pendingInvites: data.pendingInvites.filter((invite) => invite.id !== inviteId),
  };
}

/** Adds a pending invite, replacing any already waiting for the same address. */
export function withPendingInvite({
  data,
  invite,
}: {
  data: PackMembersResponse;
  invite: PendingPackInvite;
}): PackMembersResponse {
  return {
    ...data,
    pendingInvites: [
      ...data.pendingInvites.filter((existing) => existing.email !== invite.email),
      invite,
    ],
  };
}

export function withEditorsCanInvite({
  data,
  editorsCanInvite,
}: {
  data: PackMembersResponse;
  editorsCanInvite: boolean;
}): PackMembersResponse {
  return { ...data, editorsCanInvite };
}

/**
 * A created or reset link. The server issues a new URL, so until it answers the link keeps the
 * old URL (or none) and callers hold Copy and Send.
 */
export function withInviteLinkRole({
  data,
  role,
}: {
  data: PackMembersResponse;
  role: PackMemberRole;
}): PackMembersResponse {
  return { ...data, inviteLink: { url: data.inviteLink?.url ?? '', role } };
}

export function withoutInviteLink(data: PackMembersResponse): PackMembersResponse {
  return { ...data, inviteLink: null };
}

/** Stop sharing: nobody else in the pack, no invites waiting, no link. */
export function unshared(data: PackMembersResponse): PackMembersResponse {
  return { ...data, members: [], pendingInvites: [], inviteLink: null };
}

export function withoutSharedPack<T extends Pick<SharedPackCard, 'id'>>({
  packs,
  packId,
}: {
  packs: readonly T[];
  packId: string;
}): T[] {
  return packs.filter((pack) => pack.id !== packId);
}

export function withoutMyInvite<T extends Pick<MyPackInvite, 'id'>>({
  invites,
  inviteId,
}: {
  invites: readonly T[];
  inviteId: string;
}): T[] {
  return invites.filter((invite) => invite.id !== inviteId);
}

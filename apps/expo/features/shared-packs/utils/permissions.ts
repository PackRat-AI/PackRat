import type { PackRole } from '../types';

export type SharingPermissions = {
  /** Invite by email and send the invite link. */
  canInvite: boolean;
  /** Change roles, remove members and cancel invites. */
  canManageMembers: boolean;
  /** Create, reset, re-role or turn off the invite link. */
  canManageLink: boolean;
  /** Toggle whether editors may invite. */
  canChangeSettings: boolean;
  /** Stop sharing the pack altogether. */
  canStopSharing: boolean;
  /** Leave the pack. */
  canLeave: boolean;
  /** Add, change and delete the pack's items. */
  canEditItems: boolean;
};

/** What a person may do in a pack's sharing, from their role. See docs/features/shared-packs.md. */
export function sharingPermissions({
  myRole,
  editorsCanInvite,
}: {
  myRole: PackRole | null | undefined;
  editorsCanInvite: boolean;
}): SharingPermissions {
  const isOwner = myRole === 'owner';
  const isEditor = myRole === 'editor';
  return {
    canInvite: isOwner || (isEditor && editorsCanInvite),
    canManageMembers: isOwner,
    canManageLink: isOwner,
    canChangeSettings: isOwner,
    canStopSharing: isOwner,
    canLeave: myRole === 'editor' || myRole === 'viewer',
    canEditItems: isOwner || isEditor,
  };
}

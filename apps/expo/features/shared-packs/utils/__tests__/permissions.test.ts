import { describe, expect, it } from 'vitest';
import { sharingPermissions } from '../permissions';

describe('sharingPermissions', () => {
  it('lets the owner manage everything but not leave', () => {
    expect(sharingPermissions({ myRole: 'owner', editorsCanInvite: false })).toEqual({
      canInvite: true,
      canManageMembers: true,
      canManageLink: true,
      canChangeSettings: true,
      canStopSharing: true,
      canLeave: false,
      canEditItems: true,
    });
  });

  it('lets an editor edit items and leave, and invite only when allowed', () => {
    const closed = sharingPermissions({ myRole: 'editor', editorsCanInvite: false });
    expect(closed).toEqual({
      canInvite: false,
      canManageMembers: false,
      canManageLink: false,
      canChangeSettings: false,
      canStopSharing: false,
      canLeave: true,
      canEditItems: true,
    });
    expect(sharingPermissions({ myRole: 'editor', editorsCanInvite: true }).canInvite).toBe(true);
  });

  it('keeps a viewer read-only even when editors may invite', () => {
    expect(sharingPermissions({ myRole: 'viewer', editorsCanInvite: true })).toEqual({
      canInvite: false,
      canManageMembers: false,
      canManageLink: false,
      canChangeSettings: false,
      canStopSharing: false,
      canLeave: true,
      canEditItems: false,
    });
  });

  it('grants nothing without a role', () => {
    const none = sharingPermissions({ myRole: null, editorsCanInvite: true });
    expect(Object.values(none).every((allowed) => allowed === false)).toBe(true);
  });
});

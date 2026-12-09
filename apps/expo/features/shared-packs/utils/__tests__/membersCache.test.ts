import { describe, expect, it } from 'vitest';
import type { PackMembersResponse } from '../../types';
import {
  isOptimisticInviteId,
  optimisticInviteId,
  unshared,
  withEditorsCanInvite,
  withInviteLinkRole,
  withMemberRole,
  withoutInviteLink,
  withoutMember,
  withoutMyInvite,
  withoutPendingInvite,
  withoutSharedPack,
  withPendingInvite,
} from '../membersCache';

const owner = { userId: 'owner', name: 'Olive', avatarUrl: null };
const ana = { userId: 'ana', name: 'Ana', avatarUrl: null, role: 'editor' as const };
const ben = { userId: 'ben', name: 'Ben', avatarUrl: null, role: 'viewer' as const };
const pending = {
  id: 'inv-1',
  email: 'cy@example.com',
  role: 'viewer' as const,
  createdAt: '2026-12-01T00:00:00.000Z',
};

function members(overrides: Partial<PackMembersResponse> = {}): PackMembersResponse {
  return {
    owner,
    members: [ana, ben],
    pendingInvites: [pending],
    inviteLink: { url: 'https://packrat.world/join/abc', role: 'viewer' },
    editorsCanInvite: false,
    myRole: 'owner',
    ...overrides,
  };
}

describe('withMemberRole', () => {
  it('changes only the named member', () => {
    const next = withMemberRole(members(), { userId: 'ben', role: 'editor' });
    expect(next.members).toEqual([ana, { ...ben, role: 'editor' }]);
  });

  it('leaves the input untouched', () => {
    const data = members();
    withMemberRole(data, { userId: 'ana', role: 'viewer' });
    expect(data.members[0]?.role).toBe('editor');
  });
});

describe('withoutMember', () => {
  it('drops the member and keeps everyone else', () => {
    expect(withoutMember(members(), 'ana').members).toEqual([ben]);
  });

  it('leaves the last member removed as an empty list', () => {
    expect(withoutMember(members({ members: [ana] }), 'ana').members).toEqual([]);
  });
});

describe('pending invites', () => {
  it('removes a cancelled invite', () => {
    expect(withoutPendingInvite(members(), 'inv-1').pendingInvites).toEqual([]);
  });

  it('appends a new invite as pending', () => {
    const invite = {
      id: optimisticInviteId('dee@example.com'),
      email: 'dee@example.com',
      role: 'editor' as const,
      createdAt: '2026-12-09T00:00:00.000Z',
    };
    expect(withPendingInvite(members(), invite).pendingInvites).toEqual([pending, invite]);
  });

  it('replaces an invite already waiting for the same address', () => {
    const again = { ...pending, id: optimisticInviteId(pending.email), role: 'editor' as const };
    expect(withPendingInvite(members(), again).pendingInvites).toEqual([again]);
  });

  it('marks placeholder ids so they cannot be cancelled before the server answers', () => {
    expect(isOptimisticInviteId(optimisticInviteId('a@b.co'))).toBe(true);
    expect(isOptimisticInviteId('inv-1')).toBe(false);
  });
});

describe('settings and link', () => {
  it('flips editors can invite', () => {
    expect(withEditorsCanInvite(members(), true).editorsCanInvite).toBe(true);
  });

  it('keeps the old url with the new role while a link is reset', () => {
    expect(withInviteLinkRole(members(), 'editor').inviteLink).toEqual({
      url: 'https://packrat.world/join/abc',
      role: 'editor',
    });
  });

  it('creates a link with no url until the server issues one', () => {
    expect(withInviteLinkRole(members({ inviteLink: null }), 'viewer').inviteLink).toEqual({
      url: '',
      role: 'viewer',
    });
  });

  it('turns the link off', () => {
    expect(withoutInviteLink(members()).inviteLink).toBeNull();
  });
});

describe('unshared', () => {
  it('clears members, invites and the link but keeps the owner and settings', () => {
    const next = unshared(members({ editorsCanInvite: true }));
    expect(next).toEqual({
      owner,
      members: [],
      pendingInvites: [],
      inviteLink: null,
      editorsCanInvite: true,
      myRole: 'owner',
    });
  });
});

describe('lists', () => {
  it('drops a left pack from Shared with me', () => {
    expect(withoutSharedPack([{ id: 'a' }, { id: 'b' }], 'a')).toEqual([{ id: 'b' }]);
  });

  it('drops a declined invite', () => {
    expect(withoutMyInvite([{ id: 'x' }, { id: 'y' }], 'y')).toEqual([{ id: 'x' }]);
  });
});

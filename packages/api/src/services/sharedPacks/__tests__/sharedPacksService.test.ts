import { beforeEach, describe, expect, it, vi } from 'vitest';

// Every query is `db.tag(label)...`; the chain resolves to the next queued
// result for that label (the last one repeats), and records each builder call.
const mocks = vi.hoisted(() => {
  const results = new Map<string, unknown[]>();
  const calls: { label: string; method: string; args: unknown[] }[] = [];
  const next = (label: string) => {
    const queue = results.get(label) ?? [];
    const value = queue.length > 1 ? queue.shift() : (queue[0] ?? []);
    // A queued Error makes that query fail, for testing what happens on a DB error.
    return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
  };
  const chain = (label: string): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === 'then') {
            const promise = next(label);
            return promise.then.bind(promise);
          }
          return (...args: unknown[]) => {
            calls.push({ label, method: String(prop), args });
            return chain(label);
          };
        },
      },
    );
  const db = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'tag') return (label: string) => chain(label);
        // Queries inside a transaction are untagged; they share the 'tx' queue,
        // resolving in call order. A failed query rejects the whole callback.
        if (prop === 'transaction') {
          return (fn: (tx: unknown) => Promise<unknown>) =>
            fn(
              new Proxy(
                {},
                {
                  get(_t, txProp) {
                    return (...args: unknown[]) => {
                      calls.push({ label: 'tx', method: String(txProp), args });
                      return chain('tx');
                    };
                  },
                },
              ),
            );
        }
        // Untagged builders only appear as subqueries, which are never awaited.
        return (...args: unknown[]) => {
          calls.push({ label: 'untagged', method: String(prop), args });
          return chain('untagged');
        };
      },
    },
  );
  return {
    results,
    calls,
    pushToUser: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => {}),
    captureApiException: vi.fn(),
    createDb: () => db,
  };
});

vi.mock('@packrat/api/db', () => ({ createDb: mocks.createDb }));
vi.mock('@packrat/api/utils/env-validation', () => ({ getEnv: () => ({}) }));
vi.mock('@packrat/api/utils/email', () => ({ sendEmail: mocks.sendEmail }));
vi.mock('@packrat/api/utils/sentry', () => ({ captureApiException: mocks.captureApiException }));
vi.mock('../../push/pushToUser', () => ({ pushToUser: mocks.pushToUser }));

import {
  acceptInvite,
  buildSharedPackCards,
  cancelInvite,
  createInvite,
  declineInvite,
  deliverSharedPackNotifications,
  disableInviteLink,
  displayNameOf,
  generateJoinToken,
  getPackMembers,
  hasUnseenChanges,
  joinWithToken,
  listMyInvites,
  listSharedPacks,
  markPackViewed,
  releasePackItemsAddedToOthersPacks,
  removeMember,
  resetInviteLink,
  SharedPackError,
  stopSharing,
  updateMemberRole,
  updateSharingSettings,
} from '../sharedPacksService';

const when = (label: string, ...values: unknown[]) => mocks.results.set(label, values);
const argsOf = (label: string, method: string) =>
  mocks.calls.filter((c) => c.label === label && c.method === method).map((c) => c.args[0]);

const T0 = new Date('2026-12-01T10:00:00.000Z');
const T1 = new Date('2026-12-02T10:00:00.000Z');
const T2 = new Date('2026-12-03T10:00:00.000Z');

const person = (id: string, name: string) => ({
  id,
  name,
  firstName: null,
  lastName: null,
  avatarUrl: null,
  image: null,
});

/** The caller's relationship to pack p1, owned by `owner`. */
const access = (memberRole: 'editor' | 'viewer' | null, owner = 'owner') =>
  when('sharedPacks.getPackAccess', [
    { id: 'p1', userId: owner, isPublic: false, name: 'JMT', memberRole },
  ]);

const sharing = (overrides: Record<string, unknown> = {}) =>
  when('sharedPacks.getSharing', [
    { inviteToken: null, inviteLinkRole: 'viewer', editorsCanInvite: false, ...overrides },
  ]);

async function refusal(promise: Promise<unknown>) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SharedPackError);
  const { httpStatus, code } = error as SharedPackError;
  return { httpStatus, code };
}

beforeEach(() => {
  mocks.results.clear();
  mocks.calls.length = 0;
  mocks.pushToUser.mockReset();
  mocks.sendEmail.mockReset();
  mocks.captureApiException.mockReset();
});

describe('displayNameOf', () => {
  it('prefers the account name, then first and last name, then a neutral fallback', () => {
    expect(displayNameOf({ name: ' Sam Lee ', firstName: 'X', lastName: null })).toBe('Sam Lee');
    expect(displayNameOf({ name: '', firstName: 'Ana', lastName: 'Ruiz' })).toBe('Ana Ruiz');
    expect(displayNameOf({ name: null, firstName: null, lastName: null })).toBe('A PackRat member');
  });
});

describe('generateJoinToken', () => {
  it('makes distinct url-safe tokens', () => {
    const a = generateJoinToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(generateJoinToken()).not.toBe(a);
  });
});

describe('hasUnseenChanges', () => {
  it('flags someone else’s change made after my last visit', () => {
    expect(
      hasUnseenChanges({
        updatedAt: T2,
        lastChangedByUserId: 'u2',
        lastViewedAt: T1,
        userId: 'u1',
      }),
    ).toBe(true);
  });

  it('flags someone else’s change when I have never opened the pack', () => {
    expect(
      hasUnseenChanges({
        updatedAt: T0,
        lastChangedByUserId: 'u2',
        lastViewedAt: null,
        userId: 'u1',
      }),
    ).toBe(true);
  });

  it('ignores my own changes, changes I have seen, and unattributed changes', () => {
    expect(
      hasUnseenChanges({
        updatedAt: T2,
        lastChangedByUserId: 'u1',
        lastViewedAt: T0,
        userId: 'u1',
      }),
    ).toBe(false);
    expect(
      hasUnseenChanges({
        updatedAt: T1,
        lastChangedByUserId: 'u2',
        lastViewedAt: T2,
        userId: 'u1',
      }),
    ).toBe(false);
    expect(
      hasUnseenChanges({
        updatedAt: T2,
        lastChangedByUserId: null,
        lastViewedAt: null,
        userId: 'u1',
      }),
    ).toBe(false);
  });
});

const packRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'p1',
  name: 'JMT',
  category: 'hiking',
  image: null,
  userId: 'owner',
  updatedAt: T1,
  lastChangedByUserId: null,
  lastViewedAt: null,
  ...overrides,
});

describe('buildSharedPackCards', () => {
  it('builds cards newest change first with gram weights, members and the last author', () => {
    const cards = buildSharedPackCards({
      rows: [
        { ...packRow({ id: 'old', updatedAt: T0 }), myRole: 'viewer' },
        {
          ...packRow({ id: 'new', updatedAt: T2, lastChangedByUserId: 'u3', lastViewedAt: T1 }),
          myRole: 'editor',
        },
      ],
      members: [
        { ...person('u2', 'Ana'), image: 'ana.jpg', packId: 'new', role: 'editor' },
        { ...person('u3', 'Ben'), packId: 'new', role: 'viewer' },
      ],
      items: [
        { packId: 'new', weight: 1, weightUnit: 'kg', quantity: 2, consumable: false, worn: false },
        { packId: 'new', weight: 500, weightUnit: 'g', quantity: 1, consumable: true, worn: false },
      ],
      people: new Map([
        ['owner', person('owner', 'Olive')],
        ['u3', person('u3', 'Ben')],
      ]),
      userId: 'u2',
    });

    expect(cards.map((c) => c.id)).toEqual(['new', 'old']);
    expect(cards[0]).toEqual({
      id: 'new',
      name: 'JMT',
      category: 'hiking',
      image: null,
      owner: { userId: 'owner', name: 'Olive', avatarUrl: null },
      members: [
        { userId: 'u2', name: 'Ana', avatarUrl: 'ana.jpg', role: 'editor' },
        { userId: 'u3', name: 'Ben', avatarUrl: null, role: 'viewer' },
      ],
      memberCount: 2,
      itemCount: 2,
      totalWeight: 2500,
      weightUnit: 'g',
      updatedAt: T2.toISOString(),
      lastChangedBy: { userId: 'u3', name: 'Ben' },
      hasUnseenChanges: true,
      myRole: 'editor',
    });
    expect(cards[1]).toMatchObject({
      memberCount: 0,
      itemCount: 0,
      totalWeight: 0,
      lastChangedBy: null,
      hasUnseenChanges: false,
    });
  });
});

describe('listSharedPacks', () => {
  it('returns nothing without querying details when no pack is shared', async () => {
    expect(await listSharedPacks({ userId: 'u2', scope: 'with-me' })).toEqual([]);
    expect(argsOf('sharedPacks.listItemWeights', 'select')).toHaveLength(0);
  });

  it('lists packs shared with me under my member role', async () => {
    when('sharedPacks.listWithMe', [{ ...packRow(), role: 'viewer' }]);
    when('sharedPacks.loadPeople', [person('owner', 'Olive')]);
    const [card] = await listSharedPacks({ userId: 'u2', scope: 'with-me' });
    expect(card).toMatchObject({ id: 'p1', myRole: 'viewer', owner: { name: 'Olive' } });
  });

  it('lists packs I share as their owner, filtered to packs with members or invites', async () => {
    when('sharedPacks.listByMe', [packRow()]);
    const [card] = await listSharedPacks({ userId: 'owner', scope: 'by-me' });
    expect(card?.myRole).toBe('owner');
    // Two EXISTS subqueries: members, and pending invites.
    expect(mocks.calls.filter((c) => c.label === 'untagged' && c.method === 'select')).toHaveLength(
      2,
    );
  });
});

describe('listMyInvites', () => {
  it('returns pending invites with the pack’s live item count and the inviter', async () => {
    when('sharedPacks.listMyInvites', [
      {
        id: 'i1',
        role: 'editor',
        createdAt: T0,
        packId: 'p1',
        packName: 'JMT',
        inviter: person('owner', 'Olive'),
      },
    ]);
    when('sharedPacks.countInviteItems', [{ packId: 'p1', itemCount: '4' }]);
    expect(await listMyInvites({ userId: 'u2', email: 'Ana@Example.com' })).toEqual([
      {
        id: 'i1',
        role: 'editor',
        createdAt: T0.toISOString(),
        pack: { id: 'p1', name: 'JMT', itemCount: 4 },
        invitedBy: { userId: 'owner', name: 'Olive', avatarUrl: null },
      },
    ]);
  });

  it('returns an empty list when nothing is pending', async () => {
    expect(await listMyInvites({ userId: 'u2', email: 'a@b.co' })).toEqual([]);
  });
});

const invite = (overrides: Record<string, unknown> = {}) => ({
  id: 'i1',
  packId: 'p1',
  role: 'editor',
  invitedByUserId: 'owner',
  packOwnerId: 'owner',
  packName: 'JMT',
  ...overrides,
});

describe('invite lifecycle', () => {
  it('refuses an invite that is not mine, not pending, or on a deleted pack', async () => {
    expect(await refusal(acceptInvite({ inviteId: 'i1', userId: 'u2', email: 'a@b.co' }))).toEqual({
      httpStatus: 404,
      code: 'INVITE_NOT_FOUND',
    });
  });

  it('accepting joins the pack, marks the invite accepted and tells the inviter', async () => {
    when('sharedPacks.findMyInvite', [invite()]);
    // The claim, then the member insert, inside one transaction.
    when('tx', [{ id: 'i1' }], [{ role: 'editor' }]);
    when('sharedPacks.loadPeople', [person('u2', 'Ana')]);

    const result = await acceptInvite({ inviteId: 'i1', userId: 'u2', email: 'a@b.co' });

    expect(result.packId).toBe('p1');
    expect(argsOf('tx', 'set')[0]).toMatchObject({ status: 'accepted', invitedUserId: 'u2' });
    expect(argsOf('tx', 'values')[0]).toMatchObject({ packId: 'p1', userId: 'u2', role: 'editor' });
    expect(result.notifications).toEqual([
      {
        kind: 'push',
        userId: 'owner',
        payload: {
          alert: { title: 'Ana joined JMT', body: 'They can now add and change gear.' },
          packId: 'p1',
          sharedPackEvent: 'accepted',
        },
      },
    ]);
  });

  it('accepting a pack I already belong to keeps my role and notifies no one', async () => {
    when('sharedPacks.findMyInvite', [invite()]);
    when('tx', [{ id: 'i1' }], [], [{ role: 'viewer' }]);
    const result = await acceptInvite({ inviteId: 'i1', userId: 'u2', email: 'a@b.co' });
    expect(result.notifications).toEqual([]);
  });

  it('declining marks the invite declined without joining', async () => {
    when('sharedPacks.findMyInvite', [invite()]);
    when('sharedPacks.respondToInvite', [{ id: 'i1' }]);
    await declineInvite({ inviteId: 'i1', userId: 'u2', email: 'a@b.co' });
    expect(argsOf('sharedPacks.respondToInvite', 'set')[0]).toMatchObject({ status: 'declined' });
    expect(argsOf('tx', 'values')).toHaveLength(0);
  });

  it('declining an invite an accept claimed first is a 404, not a success', async () => {
    when('sharedPacks.findMyInvite', [invite()]);
    when('sharedPacks.respondToInvite', []);
    expect(await refusal(declineInvite({ inviteId: 'i1', userId: 'u2', email: 'a@b.co' }))).toEqual(
      {
        httpStatus: 404,
        code: 'INVITE_NOT_FOUND',
      },
    );
  });

  it('cancelling a pending invite marks it cancelled', async () => {
    access(null, 'owner');
    sharing();
    when('sharedPacks.cancelInvite', [{ id: 'i1' }]);
    await cancelInvite({ packId: 'p1', inviteId: 'i1', userId: 'owner' });
    expect(argsOf('sharedPacks.cancelInvite', 'set')[0]).toMatchObject({ status: 'cancelled' });
  });

  it('cancelling an invite that is no longer pending is a 404', async () => {
    access(null, 'owner');
    sharing();
    expect(await refusal(cancelInvite({ packId: 'p1', inviteId: 'i1', userId: 'owner' }))).toEqual({
      httpStatus: 404,
      code: 'INVITE_NOT_FOUND',
    });
  });
});

describe('joinWithToken', () => {
  it('joins with the invite link’s role', async () => {
    when('sharedPacks.findInviteLink', [{ packId: 'p1', role: 'viewer', ownerId: 'owner' }]);
    when('sharedPacks.addMember', [{ role: 'viewer' }]);
    expect(await joinWithToken({ token: 't', userId: 'u2' })).toEqual({
      packId: 'p1',
      role: 'viewer',
      notifications: [],
    });
  });

  it('returns owner for the owner without adding a member row', async () => {
    when('sharedPacks.findInviteLink', [{ packId: 'p1', role: 'editor', ownerId: 'owner' }]);
    expect(await joinWithToken({ token: 't', userId: 'owner' })).toMatchObject({ role: 'owner' });
    expect(argsOf('sharedPacks.addMember', 'values')).toHaveLength(0);
  });

  it('is idempotent for an existing member', async () => {
    when('sharedPacks.findInviteLink', [{ packId: 'p1', role: 'viewer', ownerId: 'owner' }]);
    when('sharedPacks.addMember', []);
    when('sharedPacks.getMemberRole', [{ role: 'editor' }]);
    expect(await joinWithToken({ token: 't', userId: 'u2' })).toMatchObject({ role: 'editor' });
  });

  it('accepts an emailed invite token', async () => {
    when('sharedPacks.findInviteByToken', [invite({ role: 'viewer' })]);
    when('tx', [{ id: 'i1' }], [{ role: 'viewer' }]);
    const result = await joinWithToken({ token: 't', userId: 'u2' });
    expect(result).toMatchObject({ packId: 'p1', role: 'viewer' });
    expect(argsOf('tx', 'set')[0]).toMatchObject({ status: 'accepted' });
    expect(result.notifications).toHaveLength(1);
  });

  it('lets only one person in when two open the same emailed invite at once', async () => {
    // Both requests found the invite pending; the second one's claim changes no row.
    when('sharedPacks.findInviteByToken', [invite()]);
    when('tx', []);
    expect(await refusal(joinWithToken({ token: 't', userId: 'u3' }))).toEqual({
      httpStatus: 404,
      code: 'JOIN_LINK_NOT_FOUND',
    });
    expect(argsOf('tx', 'values')).toHaveLength(0);
  });

  it('a failed join fails the whole claim, so the invite is not consumed', async () => {
    const failure = new Error('connection reset');
    when('sharedPacks.findInviteByToken', [invite()]);
    when('tx', [{ id: 'i1' }], failure);
    expect(await joinWithToken({ token: 't', userId: 'u2' }).catch((e: unknown) => e)).toBe(
      failure,
    );
    // Claim and insert ran in the same transaction; nothing was written outside it.
    expect(mocks.calls.filter((c) => c.method === 'update' && c.label !== 'tx')).toEqual([]);
  });

  it('is a 404 once the link is reset or turned off', async () => {
    expect(await refusal(joinWithToken({ token: 'old', userId: 'u2' }))).toEqual({
      httpStatus: 404,
      code: 'JOIN_LINK_NOT_FOUND',
    });
  });
});

describe('getPackMembers', () => {
  beforeEach(() => {
    when('sharedPacks.listMembers', [{ ...person('u2', 'Ana'), role: 'editor' }]);
    when('sharedPacks.loadPeople', [person('owner', 'Olive')]);
    when('sharedPacks.listPendingInvites', [
      { id: 'i1', email: 'ben@x.co', role: 'viewer', createdAt: T0 },
    ]);
  });

  it('reads as missing for someone not in the pack', async () => {
    access(null);
    expect(await refusal(getPackMembers({ packId: 'p1', userId: 'stranger' }))).toEqual({
      httpStatus: 404,
      code: 'PACK_NOT_FOUND',
    });
  });

  it('shows the owner invites and the link', async () => {
    access(null, 'owner');
    sharing({ inviteToken: 'tok', inviteLinkRole: 'editor' });
    expect(await getPackMembers({ packId: 'p1', userId: 'owner' })).toEqual({
      owner: { userId: 'owner', name: 'Olive', avatarUrl: null },
      members: [{ userId: 'u2', name: 'Ana', avatarUrl: null, role: 'editor' }],
      pendingInvites: [
        { id: 'i1', email: 'ben@x.co', role: 'viewer', createdAt: T0.toISOString() },
      ],
      inviteLink: { url: 'https://packratai.com/packs/join/tok', role: 'editor' },
      editorsCanInvite: false,
      myRole: 'owner',
    });
  });

  it('hides invites and the link from a viewer', async () => {
    access('viewer');
    sharing({ inviteToken: 'tok', editorsCanInvite: true });
    expect(await getPackMembers({ packId: 'p1', userId: 'u3' })).toMatchObject({
      pendingInvites: [],
      inviteLink: null,
      myRole: 'viewer',
    });
  });

  it('shows invites to an editor only when editors may invite', async () => {
    access('editor');
    sharing({ inviteToken: 'tok', editorsCanInvite: false });
    expect(await getPackMembers({ packId: 'p1', userId: 'u2' })).toMatchObject({
      pendingInvites: [],
      inviteLink: null,
    });

    access('editor');
    sharing({ inviteToken: 'tok', editorsCanInvite: true });
    const visible = await getPackMembers({ packId: 'p1', userId: 'u2' });
    expect(visible.pendingInvites).toHaveLength(1);
    expect(visible.inviteLink?.url).toBe('https://packratai.com/packs/join/tok');
  });
});

describe('createInvite', () => {
  const create = (userId: string, email = 'Ben@X.co') =>
    createInvite({ packId: 'p1', userId, email, role: 'viewer' });
  const created = [{ id: 'i1', email: 'ben@x.co', role: 'viewer', createdAt: T0, token: 'tok' }];

  it('refuses a viewer', async () => {
    access('viewer');
    sharing({ editorsCanInvite: true });
    expect(await refusal(create('u3'))).toEqual({ httpStatus: 403, code: 'CANNOT_INVITE' });
  });

  it('refuses an editor unless the owner lets editors invite', async () => {
    access('editor');
    sharing();
    expect(await refusal(create('u2'))).toEqual({ httpStatus: 403, code: 'CANNOT_INVITE' });
  });

  it('refuses inviting yourself, the owner, or an existing member', async () => {
    access(null, 'owner');
    sharing();
    when('sharedPacks.findUserByEmail', [{ id: 'owner' }]);
    expect(await refusal(create('owner'))).toEqual({
      httpStatus: 409,
      code: 'CANNOT_INVITE_SELF',
    });

    access('editor');
    sharing({ editorsCanInvite: true });
    when('sharedPacks.findUserByEmail', [{ id: 'owner' }]);
    expect(await refusal(create('u2'))).toEqual({ httpStatus: 409, code: 'ALREADY_OWNER' });

    access(null, 'owner');
    sharing();
    when('sharedPacks.findUserByEmail', [{ id: 'u3' }]);
    when('sharedPacks.getMemberRole', [{ role: 'viewer' }]);
    expect(await refusal(create('owner'))).toEqual({ httpStatus: 409, code: 'ALREADY_MEMBER' });
  });

  it('refuses a second pending invite to the same address', async () => {
    access(null, 'owner');
    sharing();
    expect(await refusal(create('owner'))).toEqual({ httpStatus: 409, code: 'ALREADY_INVITED' });
  });

  it('invites an account holder in the app and pushes them a notification', async () => {
    access(null, 'owner');
    sharing();
    when('sharedPacks.findUserByEmail', [{ id: 'u3' }]);
    when('sharedPacks.createInvite', created);
    when('sharedPacks.loadPeople', [person('owner', 'Olive')]);

    const result = await create('owner');

    expect(argsOf('sharedPacks.createInvite', 'values')[0]).toMatchObject({
      email: 'ben@x.co',
      invitedUserId: 'u3',
      invitedByUserId: 'owner',
      role: 'viewer',
    });
    expect(result).toEqual({
      id: 'i1',
      email: 'ben@x.co',
      role: 'viewer',
      createdAt: T0.toISOString(),
      hasAccount: true,
      notifications: [
        {
          kind: 'push',
          userId: 'u3',
          payload: {
            alert: {
              title: 'Olive invited you to JMT',
              body: 'Open Shared Packs to accept or decline.',
            },
            packId: 'p1',
            sharedPackEvent: 'invited',
          },
        },
      ],
    });
  });

  it('emails a join link to an address with no account', async () => {
    access('editor');
    sharing({ editorsCanInvite: true });
    when('sharedPacks.createInvite', created);
    when('sharedPacks.loadPeople', [person('u2', 'Ana')]);

    const result = await create('u2');
    const token = (argsOf('sharedPacks.createInvite', 'values')[0] as { token: string }).token;

    expect(result.hasAccount).toBe(false);
    expect(result.notifications[0]).toMatchObject({
      kind: 'email',
      to: 'ben@x.co',
      subject: 'Ana invited you to JMT on PackRat',
    });
    const email = result.notifications[0] as { text: string };
    expect(email.text).toContain(`https://packratai.com/packs/join/${token}`);
  });
});

describe('invite link', () => {
  it('only the owner may create or reset it', async () => {
    access('editor');
    expect(await refusal(resetInviteLink({ packId: 'p1', userId: 'u2', role: 'viewer' }))).toEqual({
      httpStatus: 403,
      code: 'OWNER_ONLY',
    });
  });

  it('resetting stores a new token, so the old link stops working', async () => {
    access(null, 'owner');
    const first = await resetInviteLink({ packId: 'p1', userId: 'owner', role: 'editor' });
    access(null, 'owner');
    const second = await resetInviteLink({ packId: 'p1', userId: 'owner', role: 'editor' });

    expect(first.role).toBe('editor');
    expect(second.url).not.toBe(first.url);
    const upserts = argsOf('sharedPacks.resetInviteLink', 'onConflictDoUpdate') as {
      set: { inviteToken: string };
    }[];
    expect(upserts.map((u) => `https://packratai.com/packs/join/${u.set.inviteToken}`)).toEqual([
      first.url,
      second.url,
    ]);
  });

  it('turning it off clears the token', async () => {
    access(null, 'owner');
    await disableInviteLink({ packId: 'p1', userId: 'owner' });
    expect(argsOf('sharedPacks.disableInviteLink', 'set')[0]).toMatchObject({ inviteToken: null });
  });
});

describe('members and roles', () => {
  it('the owner changes a member’s role', async () => {
    access(null, 'owner');
    when('sharedPacks.updateMemberRole', [{ userId: 'u2', role: 'viewer', packId: 'p1' }]);
    expect(
      await updateMemberRole({ packId: 'p1', userId: 'owner', memberUserId: 'u2', role: 'viewer' }),
    ).toEqual({ userId: 'u2', role: 'viewer' });
  });

  it('changing the role of someone not in the pack is a 404', async () => {
    access(null, 'owner');
    expect(
      await refusal(
        updateMemberRole({ packId: 'p1', userId: 'owner', memberUserId: 'u9', role: 'viewer' }),
      ),
    ).toEqual({ httpStatus: 404, code: 'MEMBER_NOT_FOUND' });
  });

  it('an editor cannot change roles', async () => {
    access('editor');
    expect(
      await refusal(
        updateMemberRole({ packId: 'p1', userId: 'u2', memberUserId: 'u3', role: 'editor' }),
      ),
    ).toEqual({ httpStatus: 403, code: 'OWNER_ONLY' });
  });

  it('the owner removes a member and the member is notified', async () => {
    access(null, 'owner');
    when('sharedPacks.removeMember', [{ userId: 'u2' }]);
    when('sharedPacks.loadPeople', [person('owner', 'Olive')]);
    const result = await removeMember({ packId: 'p1', userId: 'owner', memberUserId: 'u2' });
    expect(result).toEqual({
      left: false,
      notifications: [
        {
          kind: 'push',
          userId: 'u2',
          payload: {
            alert: {
              title: "You're no longer in JMT",
              body: 'Olive removed you from this shared pack.',
            },
            packId: 'p1',
            sharedPackEvent: 'removed',
          },
        },
      ],
    });
  });

  it('a member leaves without notifying anyone', async () => {
    access('viewer');
    when('sharedPacks.removeMember', [{ userId: 'u3' }]);
    expect(await removeMember({ packId: 'p1', userId: 'u3', memberUserId: 'u3' })).toEqual({
      left: true,
      notifications: [],
    });
  });

  it('a member cannot remove someone else', async () => {
    access('editor');
    expect(await refusal(removeMember({ packId: 'p1', userId: 'u2', memberUserId: 'u3' }))).toEqual(
      { httpStatus: 403, code: 'OWNER_ONLY' },
    );
  });

  it('the owner cannot be removed or leave', async () => {
    access(null, 'owner');
    expect(
      await refusal(removeMember({ packId: 'p1', userId: 'owner', memberUserId: 'owner' })),
    ).toEqual({ httpStatus: 400, code: 'OWNER_CANNOT_LEAVE' });
  });
});

describe('sharing settings and stop sharing', () => {
  it('the owner lets editors invite', async () => {
    access(null, 'owner');
    expect(
      await updateSharingSettings({ packId: 'p1', userId: 'owner', editorsCanInvite: true }),
    ).toEqual({ editorsCanInvite: true });
    expect(argsOf('sharedPacks.updateSharing', 'values')[0]).toEqual({
      packId: 'p1',
      editorsCanInvite: true,
    });
  });

  it('stopping turns the link off, cancels invites and removes every member in one transaction', async () => {
    access(null, 'owner');
    when('tx', undefined, undefined, [{ userId: 'u2' }, { userId: 'u3' }]);
    when('sharedPacks.loadPeople', [person('owner', 'Olive')]);

    const result = await stopSharing({ packId: 'p1', userId: 'owner' });

    expect(result.removedCount).toBe(2);
    const txWrites = mocks.calls
      .filter((c) => c.label === 'tx' && ['set', 'delete'].includes(c.method))
      .map((c) => (c.method === 'delete' ? 'delete' : c.args[0]));
    // Link first, so a failure part way can never leave it live.
    expect(txWrites).toEqual([
      expect.objectContaining({ inviteToken: null }),
      expect.objectContaining({ status: 'cancelled' }),
      'delete',
    ]);
    expect(mocks.calls.some((c) => c.label.startsWith('sharedPacks.stopSharing'))).toBe(false);
    expect(result.notifications.map((n) => n.kind === 'push' && n.userId)).toEqual(['u2', 'u3']);
  });

  it('only the owner can stop sharing', async () => {
    access('editor');
    expect(await refusal(stopSharing({ packId: 'p1', userId: 'u2' }))).toEqual({
      httpStatus: 403,
      code: 'OWNER_ONLY',
    });
  });
});

describe('markPackViewed', () => {
  it('stores the owner’s visit on the sharing row', async () => {
    access(null, 'owner');
    await markPackViewed({ packId: 'p1', userId: 'owner' });
    expect(argsOf('sharedPacks.markViewedOwner', 'values')[0]).toMatchObject({
      packId: 'p1',
      ownerLastViewedAt: expect.any(Date),
    });
  });

  it('stores a member’s visit on their member row', async () => {
    access('viewer');
    await markPackViewed({ packId: 'p1', userId: 'u3' });
    expect(argsOf('sharedPacks.markViewedMember', 'set')[0]).toEqual({
      lastViewedAt: expect.any(Date),
    });
  });
});

describe('deliverSharedPackNotifications', () => {
  it('pushes and emails, and a failure never stops the rest', async () => {
    mocks.pushToUser.mockRejectedValueOnce(new Error('gateway down'));
    await deliverSharedPackNotifications([
      {
        kind: 'push',
        userId: 'u2',
        payload: { alert: { title: 't', body: 'b' }, packId: 'p1', sharedPackEvent: 'removed' },
      },
      { kind: 'email', to: 'ben@x.co', subject: 's', html: '<p>h</p>', text: 'h' },
    ]);
    expect(mocks.pushToUser).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u2', operation: 'sharedPacks.push' }),
    );
    expect(mocks.sendEmail).toHaveBeenCalledWith({
      to: 'ben@x.co',
      subject: 's',
      html: '<p>h</p>',
      text: 'h',
    });
    expect(mocks.captureApiException).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'sharedPacks.deliver.push' }),
    );
  });
});

describe('releasePackItemsAddedToOthersPacks', () => {
  it('hands the user’s items in other people’s packs to each pack’s owner', async () => {
    await releasePackItemsAddedToOthersPacks('u2');
    const methods = mocks.calls
      .filter((c) => c.label === 'sharedPacks.releaseItemAuthorship')
      .map((c) => c.method);
    expect(methods).toEqual(['update', 'set', 'from', 'where']);
  });
});

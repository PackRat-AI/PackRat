/**
 * The shared-pack routes are thin: they gate on the feature's access key,
 * call the service, send notifications after the response, and turn a
 * service refusal into its status and code.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  denied: false,
  deferred: [] as unknown[],
  service: {
    listSharedPacks: vi.fn(),
    listMyInvites: vi.fn(),
    acceptInvite: vi.fn(),
    declineInvite: vi.fn(),
    joinWithToken: vi.fn(),
    getPackMembers: vi.fn(),
    createInvite: vi.fn(),
    cancelInvite: vi.fn(),
    resetInviteLink: vi.fn(),
    disableInviteLink: vi.fn(),
    updateMemberRole: vi.fn(),
    removeMember: vi.fn(),
    updateSharingSettings: vi.fn(),
    stopSharing: vi.fn(),
    markPackViewed: vi.fn(),
    deliverSharedPackNotifications: vi.fn(async () => {}),
  },
}));

vi.mock('@packrat/api/services/sharedPacks/sharedPacksService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@packrat/api/services/sharedPacks/sharedPacksService')>();
  return { SharedPackError: actual.SharedPackError, ...mocks.service };
});

vi.mock('@packrat/api/services/push/notifyFeed', () => ({
  runAfterResponse: async (task: () => Promise<void>) => {
    mocks.deferred.push(task);
    await task();
  },
}));

vi.mock('@packrat/api/middleware/featureGate', async () => {
  const { status } = await import('elysia');
  return {
    enforceFeatureAccess: async (key: string) =>
      mocks.denied
        ? status(403, { error: 'early access', code: 'FEATURE_EARLY_ACCESS', key })
        : null,
  };
});

vi.mock('@packrat/api/middleware/auth', async () => {
  const { Elysia } = await import('elysia');
  const plugin = new Elysia({ name: 'authPlugin' })
    .derive(() => ({ user: { userId: 'u1', role: 'USER', email: 'me@test.com' } }))
    .macro({ isAuthenticated: () => ({}), isAdmin: () => ({}) })
    .as('scoped');
  return { authPlugin: plugin, adminAuthPlugin: plugin };
});

const { SharedPackError } = await import('@packrat/api/services/sharedPacks/sharedPacksService');
const { packSharingRoutes, sharedPacksRoutes } = await import('@packrat/api/routes/sharedPacks');

const call = (
  app: typeof sharedPacksRoutes | typeof packSharingRoutes,
  init: { method: string; path: string; body?: unknown },
) =>
  app.handle(
    new Request(`http://localhost${init.path}`, {
      method: init.method,
      headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );

const push = {
  kind: 'push',
  userId: 'u2',
  payload: { alert: { title: 't', body: 'b' }, packId: 'p1', sharedPackEvent: 'invited' },
};

beforeEach(() => {
  mocks.denied = false;
  mocks.deferred.length = 0;
  for (const fn of Object.values(mocks.service)) fn.mockReset();
});

describe('feature gate', () => {
  it('turns away a user without access before touching the service', async () => {
    mocks.denied = true;
    const res = await call(sharedPacksRoutes, { method: 'GET', path: '/shared-packs' });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'FEATURE_EARLY_ACCESS', key: 'shared-packs' });
    expect(mocks.service.listSharedPacks).toHaveBeenCalledTimes(0);
  });
});

describe('/shared-packs', () => {
  it('lists packs shared with me by default', async () => {
    mocks.service.listSharedPacks.mockResolvedValue([]);
    const res = await call(sharedPacksRoutes, { method: 'GET', path: '/shared-packs' });
    expect(res.status).toBe(200);
    expect(mocks.service.listSharedPacks).toHaveBeenCalledWith({ userId: 'u1', scope: 'with-me' });
  });

  it('lists packs I share', async () => {
    mocks.service.listSharedPacks.mockResolvedValue([]);
    await call(sharedPacksRoutes, { method: 'GET', path: '/shared-packs?scope=by-me' });
    expect(mocks.service.listSharedPacks).toHaveBeenCalledWith({ userId: 'u1', scope: 'by-me' });
  });

  it('rejects an unknown scope', async () => {
    const res = await call(sharedPacksRoutes, { method: 'GET', path: '/shared-packs?scope=all' });
    expect(res.status).toBe(422);
  });

  it('lists my invites by my account and email', async () => {
    mocks.service.listMyInvites.mockResolvedValue([]);
    await call(sharedPacksRoutes, { method: 'GET', path: '/shared-packs/invites' });
    expect(mocks.service.listMyInvites).toHaveBeenCalledWith({
      userId: 'u1',
      email: 'me@test.com',
    });
  });

  it('accepting returns the pack and tells the inviter after responding', async () => {
    mocks.service.acceptInvite.mockResolvedValue({ packId: 'p1', notifications: [push] });
    const res = await call(sharedPacksRoutes, {
      method: 'POST',
      path: '/shared-packs/invites/i1/accept',
    });
    expect(await res.json()).toEqual({ packId: 'p1' });
    expect(mocks.service.deliverSharedPackNotifications).toHaveBeenCalledWith([push]);
  });

  it('declining an invite that is gone is a 404 with its code', async () => {
    mocks.service.declineInvite.mockRejectedValue(
      new SharedPackError({ message: 'gone', httpStatus: 404, code: 'INVITE_NOT_FOUND' }),
    );
    const res = await call(sharedPacksRoutes, {
      method: 'POST',
      path: '/shared-packs/invites/i1/decline',
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'gone', code: 'INVITE_NOT_FOUND' });
  });

  it('joining returns the pack and my role without notifying when there is nothing to send', async () => {
    mocks.service.joinWithToken.mockResolvedValue({
      packId: 'p1',
      role: 'viewer',
      notifications: [],
    });
    const res = await call(sharedPacksRoutes, {
      method: 'POST',
      path: '/shared-packs/join',
      body: { token: 'tok' },
    });
    expect(await res.json()).toEqual({ packId: 'p1', role: 'viewer' });
    expect(mocks.service.joinWithToken).toHaveBeenCalledWith({ token: 'tok', userId: 'u1' });
    expect(mocks.deferred).toHaveLength(0);
  });
});

describe('/packs/:packId sharing', () => {
  it('returns the members sheet', async () => {
    mocks.service.getPackMembers.mockResolvedValue({ myRole: 'owner' });
    const res = await call(packSharingRoutes, { method: 'GET', path: '/packs/p1/members' });
    expect(await res.json()).toEqual({ myRole: 'owner' });
  });

  it('creates an invite with a 201, lowercasing the address, and sends it after responding', async () => {
    mocks.service.createInvite.mockResolvedValue({
      id: 'i1',
      email: 'ben@x.co',
      role: 'editor',
      createdAt: '2026-12-01T00:00:00.000Z',
      hasAccount: true,
      notifications: [push],
    });
    const res = await call(packSharingRoutes, {
      method: 'POST',
      path: '/packs/p1/invites',
      body: { email: ' Ben@X.co ', role: 'editor' },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: 'i1',
      email: 'ben@x.co',
      role: 'editor',
      createdAt: '2026-12-01T00:00:00.000Z',
      hasAccount: true,
    });
    expect(mocks.service.createInvite).toHaveBeenCalledWith({
      packId: 'p1',
      userId: 'u1',
      email: 'ben@x.co',
      role: 'editor',
    });
    expect(mocks.service.deliverSharedPackNotifications).toHaveBeenCalledWith([push]);
  });

  it('returns a duplicate invite as a 409 with its code', async () => {
    mocks.service.createInvite.mockRejectedValue(
      new SharedPackError({ message: 'dup', httpStatus: 409, code: 'ALREADY_MEMBER' }),
    );
    const res = await call(packSharingRoutes, {
      method: 'POST',
      path: '/packs/p1/invites',
      body: { email: 'ben@x.co', role: 'viewer' },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'dup', code: 'ALREADY_MEMBER' });
  });

  it('rejects an invite with a bad address or role', async () => {
    const res = await call(packSharingRoutes, {
      method: 'POST',
      path: '/packs/p1/invites',
      body: { email: 'not-an-email', role: 'owner' },
    });
    expect(res.status).toBe(422);
    expect(mocks.service.createInvite).toHaveBeenCalledTimes(0);
  });

  it('cancels an invite', async () => {
    const res = await call(packSharingRoutes, { method: 'DELETE', path: '/packs/p1/invites/i1' });
    expect(await res.json()).toEqual({ success: true });
    expect(mocks.service.cancelInvite).toHaveBeenCalledWith({
      packId: 'p1',
      inviteId: 'i1',
      userId: 'u1',
    });
  });

  it('resets and turns off the invite link', async () => {
    mocks.service.resetInviteLink.mockResolvedValue({
      url: 'https://x/packs/join/t',
      role: 'viewer',
    });
    const put = await call(packSharingRoutes, {
      method: 'PUT',
      path: '/packs/p1/invite-link',
      body: { role: 'viewer' },
    });
    expect(await put.json()).toEqual({ url: 'https://x/packs/join/t', role: 'viewer' });

    const del = await call(packSharingRoutes, { method: 'DELETE', path: '/packs/p1/invite-link' });
    expect(await del.json()).toEqual({ success: true });
    expect(mocks.service.disableInviteLink).toHaveBeenCalledWith({ packId: 'p1', userId: 'u1' });
  });

  it('changes a member’s role', async () => {
    mocks.service.updateMemberRole.mockResolvedValue({ userId: 'u2', role: 'viewer' });
    const res = await call(packSharingRoutes, {
      method: 'PATCH',
      path: '/packs/p1/members/u2',
      body: { role: 'viewer' },
    });
    expect(await res.json()).toEqual({ userId: 'u2', role: 'viewer' });
  });

  it('removing a member tells them after responding', async () => {
    mocks.service.removeMember.mockResolvedValue({ left: false, notifications: [push] });
    const res = await call(packSharingRoutes, { method: 'DELETE', path: '/packs/p1/members/u2' });
    expect(await res.json()).toEqual({ success: true, left: false });
    expect(mocks.service.deliverSharedPackNotifications).toHaveBeenCalledWith([push]);
  });

  it('a refused removal keeps its status', async () => {
    mocks.service.removeMember.mockRejectedValue(
      new SharedPackError({ message: 'no', httpStatus: 400, code: 'OWNER_CANNOT_LEAVE' }),
    );
    const res = await call(packSharingRoutes, { method: 'DELETE', path: '/packs/p1/members/u1' });
    expect(res.status).toBe(400);
  });

  it('updates sharing settings and stops sharing', async () => {
    mocks.service.updateSharingSettings.mockResolvedValue({ editorsCanInvite: true });
    const patch = await call(packSharingRoutes, {
      method: 'PATCH',
      path: '/packs/p1/sharing',
      body: { editorsCanInvite: true },
    });
    expect(await patch.json()).toEqual({ editorsCanInvite: true });

    mocks.service.stopSharing.mockResolvedValue({ removedCount: 2, notifications: [] });
    const del = await call(packSharingRoutes, { method: 'DELETE', path: '/packs/p1/sharing' });
    expect(await del.json()).toEqual({ success: true, removedCount: 2 });
  });

  it('marks a pack viewed', async () => {
    const res = await call(packSharingRoutes, { method: 'POST', path: '/packs/p1/viewed' });
    expect(await res.json()).toEqual({ success: true });
    expect(mocks.service.markPackViewed).toHaveBeenCalledWith({ packId: 'p1', userId: 'u1' });
  });

  it('lets an unexpected error through to the global handler', async () => {
    mocks.service.markPackViewed.mockRejectedValue(new Error('db down'));
    const res = await call(packSharingRoutes, { method: 'POST', path: '/packs/p1/viewed' });
    expect(res.status).toBe(500);
  });
});

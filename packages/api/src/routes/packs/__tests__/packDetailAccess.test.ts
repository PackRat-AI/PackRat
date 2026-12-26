/**
 * `GET /packs/:packId` opens shared pack links in the apps. A pack made private
 * must stop opening for anyone but its owner and its shared-pack members, and
 * must read as missing rather than forbidden so the link gives nothing away.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const NOW = new Date('2026-12-01T00:00:00.000Z');

const state = vi.hoisted(() => ({
  pack: null as Record<string, unknown> | null,
  memberRole: null as 'editor' | 'viewer' | null,
}));

vi.mock('@packrat/api/services/sharedPacks/access', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@packrat/api/services/sharedPacks/access')>();
  return {
    ...actual,
    getPackRole: async ({ ownerId, userId }: { ownerId: string; userId: string }) =>
      ownerId === userId ? 'owner' : state.memberRole,
  };
});

vi.mock('@packrat/api/db', () => ({
  createDb: () => {
    const db = {
      tag: () => db,
      query: { packs: { findFirst: async () => state.pack } },
    };
    return db;
  },
}));

vi.mock('@packrat/api/middleware/auth', async () => {
  const { Elysia } = await import('elysia');
  const plugin = new Elysia({ name: 'authPlugin' })
    .derive(() => ({ user: { userId: 'viewer-1', role: 'USER', email: 't@test.com' } }))
    .macro({ isAuthenticated: () => ({}), isAdmin: () => ({}) })
    .as('scoped');
  return { authPlugin: plugin, adminAuthPlugin: plugin };
});

const { packsRoutes } = await import('@packrat/api/routes/packs');

const pack = (overrides: Record<string, unknown>) => ({
  id: 'pack-1',
  userId: 'owner-1',
  name: 'JMT',
  description: null,
  category: 'hiking',
  isPublic: true,
  image: null,
  tags: null,
  templateId: null,
  deleted: false,
  isAIGenerated: false,
  localCreatedAt: NOW,
  localUpdatedAt: NOW,
  createdAt: NOW,
  updatedAt: NOW,
  items: [],
  ...overrides,
});

const get = () =>
  packsRoutes.handle(
    new Request('http://localhost/packs/pack-1', { headers: { authorization: 'Bearer t' } }),
  );

beforeEach(() => {
  state.pack = null;
  state.memberRole = null;
});

describe('GET /packs/:packId access', () => {
  it("returns someone else's public pack", async () => {
    state.pack = pack({ isPublic: true });
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 'pack-1', isPublic: true, totalWeight: 0 });
  });

  it('returns your own private pack', async () => {
    state.pack = pack({ isPublic: false, userId: 'viewer-1' });
    expect((await get()).status).toBe(200);
  });

  it("reads someone else's private pack as missing", async () => {
    state.pack = pack({ isPublic: false });
    expect((await get()).status).toBe(404);
  });

  it('returns a private pack to a viewer it is shared with', async () => {
    state.pack = pack({ isPublic: false });
    state.memberRole = 'viewer';
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 'pack-1', userId: 'owner-1' });
  });

  it('returns a private pack to an editor it is shared with', async () => {
    state.pack = pack({ isPublic: false });
    state.memberRole = 'editor';
    expect((await get()).status).toBe(200);
  });

  it('returns 404 for a missing or deleted pack', async () => {
    expect((await get()).status).toBe(404);
  });
});

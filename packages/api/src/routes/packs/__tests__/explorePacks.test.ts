/**
 * Explore lists other people's public packs only, and Duplicate copies one into
 * the caller's My Packs behind the duplicate-packs access gate.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const NOW = new Date('2026-12-01T00:00:00.000Z');

const state = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  duplicatePack: vi.fn(),
  enforceFeatureAccess: vi.fn(),
}));

vi.mock('@packrat/api/db', () => ({
  createDb: () => {
    const db = {
      tag: () => db,
      query: { packs: { findMany: state.findMany, findFirst: state.findFirst } },
    };
    return db;
  },
}));

vi.mock('@packrat/api/services/duplicatePackService', () => ({
  duplicatePack: state.duplicatePack,
}));

vi.mock('@packrat/api/middleware/featureGate', () => ({
  enforceFeatureAccess: state.enforceFeatureAccess,
}));

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return {
    ...actual,
    and: (...args: unknown[]) => ({ and: args }),
    eq: (col: { name: string }, val: unknown) => ({ eq: [col.name, val] }),
    ne: (col: { name: string }, val: unknown) => ({ ne: [col.name, val] }),
  };
});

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

const auth = { authorization: 'Bearer t', 'content-type': 'application/json' };

beforeEach(() => {
  vi.clearAllMocks();
  state.enforceFeatureAccess.mockResolvedValue(null);
});

describe('GET /packs/explore', () => {
  it("filters to public, live packs that are not the viewer's own", async () => {
    state.findMany.mockResolvedValue([pack({})]);

    const res = await packsRoutes.handle(
      new Request('http://localhost/packs/explore', { headers: auth }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([expect.objectContaining({ id: 'pack-1', totalWeight: 0 })]);
    const [query] = state.findMany.mock.calls[0] ?? [];
    expect(query.where).toEqual({
      and: [
        { eq: ['is_public', true] },
        { eq: ['deleted', false] },
        { ne: ['user_id', 'viewer-1'] },
      ],
    });
    expect(query).toMatchObject({ limit: 50, offset: 0 });
  });

  it('honours limit and offset', async () => {
    state.findMany.mockResolvedValue([]);

    await packsRoutes.handle(
      new Request('http://localhost/packs/explore?limit=10&offset=20', { headers: auth }),
    );

    expect(state.findMany.mock.calls[0]?.[0]).toMatchObject({ limit: 10, offset: 20 });
  });
});

describe('POST /packs/:packId/duplicate', () => {
  const post = () =>
    packsRoutes.handle(
      new Request('http://localhost/packs/pack-1/duplicate', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ id: 'copy-1' }),
      }),
    );

  it('returns the new pack with 201', async () => {
    state.duplicatePack.mockResolvedValue({ ok: true, packId: 'copy-1', created: true });
    state.findFirst.mockResolvedValue(
      pack({ id: 'copy-1', userId: 'viewer-1', name: 'JMT (copy)', isPublic: false }),
    );

    const res = await post();

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: 'copy-1', name: 'JMT (copy)', isPublic: false });
    expect(state.duplicatePack).toHaveBeenCalledWith({
      sourcePackId: 'pack-1',
      newPackId: 'copy-1',
      userId: 'viewer-1',
    });
  });

  it('returns 200 for a replayed request', async () => {
    state.duplicatePack.mockResolvedValue({ ok: true, packId: 'copy-1', created: false });
    state.findFirst.mockResolvedValue(pack({ id: 'copy-1', userId: 'viewer-1' }));

    expect((await post()).status).toBe(200);
  });

  it('returns 404 when the source cannot be seen', async () => {
    state.duplicatePack.mockResolvedValue({ ok: false, reason: 'not_found' });
    expect((await post()).status).toBe(404);
  });

  it("returns 409 when the id belongs to someone else's pack", async () => {
    state.duplicatePack.mockResolvedValue({ ok: false, reason: 'id_taken' });
    expect((await post()).status).toBe(409);
  });

  it('stops at the access gate', async () => {
    state.enforceFeatureAccess.mockResolvedValue(
      new Response(JSON.stringify({ code: 'FEATURE_EARLY_ACCESS' }), { status: 403 }),
    );

    expect((await post()).status).toBe(403);
    expect(state.enforceFeatureAccess).toHaveBeenCalledWith('duplicate-packs', 'viewer-1');
    expect(state.duplicatePack).not.toHaveBeenCalled();
  });
});

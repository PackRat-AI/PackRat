/**
 * Shared packs widen item access: editors change items like the owner,
 * viewers read only, and someone outside a private pack is turned away. Every
 * change records who made it so members see the last author.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const NOW = new Date('2026-12-01T00:00:00.000Z');

type Role = 'owner' | 'editor' | 'viewer' | null;

const state = vi.hoisted(() => ({
  role: null as 'owner' | 'editor' | 'viewer' | null,
  isPublic: false,
  packExists: true,
  item: null as Record<string, unknown> | null,
  itemsQueryWhere: [] as unknown[],
  recordedChanges: [] as { packId: string; userId: string }[],
  deleted: [] as unknown[],
  updates: [] as Record<string, unknown>[],
}));

vi.mock('@packrat/api/services/sharedPacks/access', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@packrat/api/services/sharedPacks/access')>();
  return {
    ...actual,
    getPackAccess: async () =>
      state.packExists
        ? {
            pack: { id: 'pack-1', userId: 'owner-1', isPublic: state.isPublic, name: 'JMT' },
            role: state.role,
          }
        : null,
    getPackRole: async () => state.role,
    recordPackChange: async (change: { packId: string; userId: string }) => {
      state.recordedChanges.push(change);
    },
  };
});

vi.mock('@packrat/api/utils/env-validation', () => ({ getEnv: () => ({}) }));
vi.mock('@packrat/api/services/embeddingService', () => ({
  generateEmbedding: async () => null,
}));

const itemRow = () => ({
  id: 'item-1',
  name: 'Stove',
  description: null,
  weight: 100,
  weightUnit: 'g',
  quantity: 1,
  category: 'Kitchen',
  consumable: false,
  worn: false,
  image: null,
  notes: null,
  packId: 'pack-1',
  catalogItemId: null,
  gearItemId: null,
  userId: 'owner-1',
  deleted: false,
  isAIGenerated: false,
  templateItemId: null,
  embedding: null,
  createdAt: NOW,
  updatedAt: NOW,
});

vi.mock('@packrat/api/db', () => ({
  createDb: () => {
    const returning = async () => [itemRow()];
    const db = {
      tag: () => db,
      query: {
        packs: {
          findFirst: async () =>
            state.packExists ? { id: 'pack-1', userId: 'owner-1', isPublic: state.isPublic } : null,
        },
        packItems: {
          findFirst: async () => state.item,
          findMany: async ({ where }: { where: unknown }) => {
            state.itemsQueryWhere.push(where);
            return [];
          },
        },
      },
      insert: () => ({ values: () => ({ returning }) }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          state.updates.push(values);
          const result = Promise.resolve([]);
          return { where: () => Object.assign(result, { returning }) };
        },
      }),
      delete: () => ({
        where: async (where: unknown) => {
          state.deleted.push(where);
        },
      }),
    };
    return db;
  },
}));

vi.mock('@packrat/api/middleware/auth', async () => {
  const { Elysia } = await import('elysia');
  const plugin = new Elysia({ name: 'authPlugin' })
    .derive(() => ({ user: { userId: 'member-1', role: 'USER', email: 'm@test.com' } }))
    .macro({ isAuthenticated: () => ({}), isAdmin: () => ({}) })
    .as('scoped');
  return { authPlugin: plugin, adminAuthPlugin: plugin };
});

const { packsRoutes } = await import('@packrat/api/routes/packs');

const request = ({ method, path, body }: { method: string; path: string; body?: unknown }) =>
  packsRoutes.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

const addItem = () =>
  request({
    method: 'POST',
    path: '/packs/pack-1/items',
    body: { id: 'item-1', name: 'Stove', weight: 100, weightUnit: 'g', quantity: 1 },
  });

const as = (role: Role) => {
  state.role = role;
};

beforeEach(() => {
  state.role = null;
  state.isPublic = false;
  state.packExists = true;
  state.item = itemRow();
  state.itemsQueryWhere.length = 0;
  state.recordedChanges.length = 0;
  state.deleted.length = 0;
  state.updates.length = 0;
});

describe('POST /packs/:packId/items', () => {
  it('lets an editor add an item and records them as the last author', async () => {
    as('editor');
    const res = await addItem();
    expect(res.status).toBe(201);
    expect(state.recordedChanges).toEqual([{ packId: 'pack-1', userId: 'member-1' }]);
  });

  it('refuses a viewer', async () => {
    as('viewer');
    const res = await addItem();
    expect(res.status).toBe(403);
    expect(state.recordedChanges).toEqual([]);
  });

  it('refuses a stranger to a public pack', async () => {
    state.isPublic = true;
    expect((await addItem()).status).toBe(403);
  });

  it('reads as missing to a stranger to a private pack', async () => {
    expect((await addItem()).status).toBe(404);
  });
});

describe('PATCH /packs/items/:itemId', () => {
  it('lets an editor change an item someone else added', async () => {
    as('editor');
    const res = await request({
      method: 'PATCH',
      path: '/packs/items/item-1',
      body: { name: 'Stove v2' },
    });
    expect(res.status).toBe(200);
    expect(state.recordedChanges).toEqual([{ packId: 'pack-1', userId: 'member-1' }]);
  });

  it('refuses a viewer', async () => {
    as('viewer');
    const res = await request({
      method: 'PATCH',
      path: '/packs/items/item-1',
      body: { name: 'Stove v2' },
    });
    expect(res.status).toBe(404);
    expect(state.recordedChanges).toEqual([]);
  });
});

describe('DELETE /packs/items/:itemId', () => {
  it('lets an editor delete an item by marking it deleted, keeping the row', async () => {
    as('editor');
    const res = await request({ method: 'DELETE', path: '/packs/items/item-1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, itemId: 'item-1' });
    expect(state.deleted).toHaveLength(0);
    expect(state.updates).toEqual([{ deleted: true, updatedAt: expect.any(Date) }]);
    expect(state.recordedChanges).toEqual([{ packId: 'pack-1', userId: 'member-1' }]);
  });

  it('refuses a viewer and deletes nothing', async () => {
    as('viewer');
    expect((await request({ method: 'DELETE', path: '/packs/items/item-1' })).status).toBe(404);
    expect(state.deleted).toHaveLength(0);
    expect(state.updates).toHaveLength(0);
  });
});

describe('GET /packs/:packId/items', () => {
  it('lets a viewer of a private pack read its items', async () => {
    as('viewer');
    const res = await request({ method: 'GET', path: '/packs/pack-1/items' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('refuses a stranger to a private pack', async () => {
    expect((await request({ method: 'GET', path: '/packs/pack-1/items' })).status).toBe(403);
    expect(state.itemsQueryWhere).toHaveLength(0);
  });
});

describe('GET /packs/items/:itemId', () => {
  it('lets a member read an item they did not add', async () => {
    as('viewer');
    state.item = { ...itemRow(), pack: { userId: 'owner-1', isPublic: false } };
    const res = await request({ method: 'GET', path: '/packs/items/item-1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 'item-1', name: 'Stove' });
  });

  it('refuses a stranger to a private pack', async () => {
    state.item = { ...itemRow(), pack: { userId: 'owner-1', isPublic: false } };
    expect((await request({ method: 'GET', path: '/packs/items/item-1' })).status).toBe(403);
  });
});

/**
 * `GET /packs/public/:packId` backs shared pack links on packratai.com. It is
 * reachable without signing in, so these pin that it answers anonymously and
 * that a pack the service does not return (private, deleted, missing) is a 404.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getPublicPack: vi.fn() }));

vi.mock('@packrat/api/services/publicPackService', () => mocks);

// A real auth plugin would reject a request without a token on a protected
// route; this one only records whether the route asked for auth at all.
vi.mock('@packrat/api/middleware/auth', async () => {
  const { Elysia } = await import('elysia');
  const plugin = new Elysia({ name: 'authPlugin' })
    .macro({
      isAuthenticated: () => ({
        beforeHandle: () => new Response('Unauthorized', { status: 401 }),
      }),
      isAdmin: () => ({}),
    })
    .as('scoped');
  return { authPlugin: plugin, adminAuthPlugin: plugin };
});

const { packsRoutes } = await import('@packrat/api/routes/packs');

const PACK = {
  id: 'pack-1',
  name: 'JMT thru-hike',
  description: 'Two weeks in the Sierra.',
  category: 'hiking',
  itemCount: 1,
  totalGrams: 1200,
  baseGrams: 1200,
  wornGrams: 0,
  consumableGrams: 0,
  categories: [
    {
      name: 'Shelter',
      totalGrams: 1200,
      items: [
        {
          name: 'Tent',
          weight: 1.2,
          weightUnit: 'kg',
          quantity: 1,
          worn: false,
          consumable: false,
        },
      ],
    },
  ],
};

const get = (path: string) => packsRoutes.handle(new Request(`http://localhost${path}`));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /packs/public/:packId', () => {
  it('returns a public pack without sign-in', async () => {
    mocks.getPublicPack.mockResolvedValue(PACK);

    const res = await get('/packs/public/pack-1');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(PACK);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    expect(mocks.getPublicPack).toHaveBeenCalledWith({ packId: 'pack-1' });
  });

  it('returns 404 when the pack is private, deleted or missing', async () => {
    mocks.getPublicPack.mockResolvedValue(null);

    const res = await get('/packs/public/pack-2');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Pack not found' });
  });

  it('rejects an over-long id before reaching the database', async () => {
    const res = await get(`/packs/public/${'x'.repeat(65)}`);

    expect(res.status).toBe(422);
    expect(mocks.getPublicPack).toHaveBeenCalledTimes(0);
  });
});

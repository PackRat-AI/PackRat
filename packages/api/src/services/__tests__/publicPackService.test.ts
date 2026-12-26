import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Each `db.tag(label)` chain resolves with the rows queued for that label. */
const mocks = vi.hoisted(() => ({
  results: new Map<string, unknown[]>(),
  calls: [] as Array<{ label: string; method: string; args: unknown[] }>,
}));

vi.mock('@packrat/api/db', () => ({
  createDb: () => ({
    tag: (label: string) => {
      const proxy: object = new Proxy(
        {},
        {
          get(_target, prop) {
            if (prop === 'then') {
              const value = mocks.results.get(label) ?? [];
              return (resolve: (v: unknown) => void) => resolve(value);
            }
            return (...args: unknown[]) => {
              mocks.calls.push({ label, method: String(prop), args });
              return proxy;
            };
          },
        },
      );
      return proxy;
    },
  }),
}));

const { getPublicPack, toPublicPack } = await import('@packrat/api/services/publicPackService');

const PACK = { id: 'pack-1', name: 'JMT', description: ' Two weeks. ', category: 'hiking' };
const item = (overrides: Record<string, unknown>) => ({
  name: 'Item',
  weight: 100,
  weightUnit: 'g' as const,
  quantity: 1,
  worn: false,
  consumable: false,
  category: 'Misc',
  ...overrides,
});

beforeEach(() => {
  mocks.results.clear();
  mocks.calls.length = 0;
});

describe('toPublicPack', () => {
  it('totals base, worn and consumable weight, counting quantity', () => {
    const pack = toPublicPack({
      pack: PACK,
      items: [
        item({ name: 'Tent', weight: 1, weightUnit: 'kg', category: 'Shelter' }),
        item({ name: 'Boots', weight: 500, worn: true, category: 'Clothing' }),
        item({ name: 'Bar', weight: 50, quantity: 4, consumable: true, category: 'Food' }),
      ],
    });

    expect(pack).toMatchObject({
      id: 'pack-1',
      description: 'Two weeks.',
      itemCount: 6,
      totalGrams: 1700,
      baseGrams: 1000,
      wornGrams: 500,
      consumableGrams: 200,
    });
  });

  it('orders categories and items heaviest first, uncategorised last, and drops the category from items', () => {
    const pack = toPublicPack({
      pack: PACK,
      items: [
        item({ name: 'Spork', weight: 20, category: null }),
        item({ name: 'Stakes', weight: 80, category: 'Shelter' }),
        item({ name: 'Tent', weight: 900, category: 'Shelter' }),
        item({ name: 'Stove', weight: 300, category: 'Kitchen' }),
      ],
    });

    expect(pack.categories.map((c) => [c.name, c.totalGrams, c.items.map((i) => i.name)])).toEqual([
      ['Shelter', 980, ['Tent', 'Stakes']],
      ['Kitchen', 300, ['Stove']],
      [null, 20, ['Spork']],
    ]);
    expect(pack.categories[0]?.items[0]).not.toHaveProperty('category');
  });

  it('treats a blank category and blank description as none', () => {
    const pack = toPublicPack({
      pack: { ...PACK, description: '  ' },
      items: [item({ category: '  ' })],
    });

    expect(pack.description).toBeNull();
    expect(pack.categories.map((c) => c.name)).toEqual([null]);
  });

  it('handles a pack with no items', () => {
    expect(toPublicPack({ pack: PACK, items: [] })).toMatchObject({
      itemCount: 0,
      totalGrams: 0,
      categories: [],
    });
  });
});

describe('getPublicPack', () => {
  it('returns null and skips the item query when no public pack matches', async () => {
    expect(await getPublicPack({ packId: 'pack-1' })).toBeNull();
    expect(mocks.calls.some((c) => c.label === 'packs.getPublicItems')).toBe(false);
  });

  it('projects only the shown columns and builds the pack', async () => {
    mocks.results.set('packs.getPublic', [PACK]);
    mocks.results.set('packs.getPublicItems', [item({ name: 'Tent', weight: 1200 })]);

    const pack = await getPublicPack({ packId: 'pack-1' });

    expect(pack).toMatchObject({ id: 'pack-1', totalGrams: 1200, itemCount: 1 });
    const selects = mocks.calls.filter((c) => c.method === 'select');
    expect(selects.map((c) => Object.keys(c.args[0] as object).sort())).toEqual([
      ['category', 'description', 'id', 'name'],
      ['category', 'consumable', 'name', 'quantity', 'weight', 'weightUnit', 'worn'],
    ]);
  });
});

import type { GearItem } from '@packrat/schemas/gear';
import { describe, expect, it } from 'vitest';
import {
  buildOptimisticGear,
  categoryKey,
  filterGear,
  findGearForCatalogItem,
  gearCategories,
  gearRowGrams,
  gearTotals,
  groupGearByCategory,
  isGearInPack,
  linkGearToPack,
  matchesGearQuery,
  patchGear,
  removeGear,
  sortGear,
  upsertGear,
} from '../gearInventory';

const gear = (over: Partial<GearItem> & { id: string }): GearItem =>
  buildOptimisticGear({
    id: over.id,
    userId: 'u1',
    now: over.createdAt ?? '2026-01-01T00:00:00.000Z',
    fields: { name: over.id, weight: 100, weightUnit: 'g', ...over },
  });

const tent = gear({
  id: 'tent',
  name: 'Tent',
  brand: 'Big Agnes',
  category: 'Shelter',
  weight: 1,
  weightUnit: 'kg',
  createdAt: '2026-01-03T00:00:00.000Z',
});
const stove = gear({
  id: 'stove',
  name: 'stove',
  brand: 'MSR',
  category: 'Kitchen',
  weight: 80,
  notes: 'Needs a canister',
  createdAt: '2026-01-02T00:00:00.000Z',
});
const socks = gear({ id: 'socks', name: 'Socks', weight: 50, quantity: 3, category: null });
const oldPad = gear({ id: 'pad', name: 'Old pad', category: 'Shelter', status: 'retired' });
const gone = gear({ id: 'gone', name: 'Gone', deleted: true });
const all = [tent, stove, socks, oldPad, gone];

describe('categoryKey', () => {
  it('trims and maps blanks to the empty key', () => {
    expect(categoryKey(' Shelter ')).toBe('Shelter');
    expect(categoryKey(null)).toBe('');
    expect(categoryKey(undefined)).toBe('');
  });
});

describe('gearRowGrams', () => {
  it('converts units and multiplies by quantity', () => {
    expect(gearRowGrams(tent)).toBe(1000);
    expect(gearRowGrams(socks)).toBe(150);
  });
});

describe('matchesGearQuery', () => {
  it('matches name, brand, category and notes case-insensitively', () => {
    expect(matchesGearQuery({ item: tent, query: 'agnes' })).toBe(true);
    expect(matchesGearQuery({ item: stove, query: 'CANISTER' })).toBe(true);
    expect(matchesGearQuery({ item: stove, query: 'kitchen' })).toBe(true);
    expect(matchesGearQuery({ item: tent, query: 'stove' })).toBe(false);
    expect(matchesGearQuery({ item: tent, query: '  ' })).toBe(true);
  });
});

describe('filterGear', () => {
  it('hides retired and deleted gear by default', () => {
    expect(
      filterGear({ items: all, filter: { query: '', categories: [], retired: false } }).map(
        (g) => g.id,
      ),
    ).toEqual(['tent', 'stove', 'socks']);
  });
  it('shows only retired gear when the Retired filter is on', () => {
    expect(
      filterGear({ items: all, filter: { query: '', categories: [], retired: true } }).map(
        (g) => g.id,
      ),
    ).toEqual(['pad']);
  });
  it('narrows by category, including uncategorized, and by query', () => {
    expect(
      filterGear({
        items: all,
        filter: { query: '', categories: ['Shelter', ''], retired: false },
      }).map((g) => g.id),
    ).toEqual(['tent', 'socks']);
    expect(
      filterGear({ items: all, filter: { query: 'msr', categories: [], retired: false } }),
    ).toEqual([stove]);
  });
});

describe('sortGear', () => {
  const items = [tent, stove, socks];
  it('sorts by name ignoring case', () => {
    expect(sortGear({ items, sort: 'name' }).map((g) => g.id)).toEqual(['socks', 'stove', 'tent']);
  });
  it('sorts heaviest first', () => {
    expect(sortGear({ items, sort: 'weight' }).map((g) => g.id)).toEqual([
      'tent',
      'socks',
      'stove',
    ]);
  });
  it('sorts by weight then name on ties', () => {
    const a = gear({ id: 'a', name: 'B' });
    const b = gear({ id: 'b', name: 'A' });
    expect(sortGear({ items: [a, b], sort: 'weight' }).map((g) => g.id)).toEqual(['b', 'a']);
  });
  it('sorts by category and brand with blanks last', () => {
    expect(sortGear({ items, sort: 'category' }).map((g) => g.id)).toEqual([
      'stove',
      'tent',
      'socks',
    ]);
    expect(sortGear({ items, sort: 'brand' }).map((g) => g.id)).toEqual(['tent', 'stove', 'socks']);
    expect(
      sortGear({ items: [socks, gear({ id: 'x', name: 'Socks' })], sort: 'brand' }).map(
        (g) => g.id,
      ),
    ).toEqual(['socks', 'x']);
  });
  it('sorts newest first by date added', () => {
    expect(sortGear({ items, sort: 'dateAdded' }).map((g) => g.id)).toEqual([
      'tent',
      'stove',
      'socks',
    ]);
  });
});

describe('groupGearByCategory', () => {
  it('groups alphabetically with uncategorized last and totals each group', () => {
    const sections = groupGearByCategory([tent, socks, stove, oldPad]);
    expect(sections.map((s) => s.key)).toEqual(['Kitchen', 'Shelter', '']);
    expect(sections[1]).toMatchObject({ count: 2, grams: 1100 });
    expect(sections[1]?.data.map((g) => g.id)).toEqual(['tent', 'pad']);
    expect(sections[2]).toMatchObject({ count: 1, grams: 150 });
  });
});

describe('gearTotals and gearCategories', () => {
  it('counts rows and sums weight', () => {
    expect(gearTotals([tent, socks])).toEqual({ count: 2, grams: 1150 });
  });
  it('lists distinct categories without blanks', () => {
    expect(gearCategories(all)).toEqual(['Kitchen', 'Shelter']);
  });
});

describe('findGearForCatalogItem', () => {
  const owned = gear({ id: 'owned', catalogItemId: 7 });
  const deleted = gear({ id: 'del', catalogItemId: 8, deleted: true });
  it('finds live gear by catalog id', () => {
    expect(findGearForCatalogItem({ items: [owned, deleted], catalogItemId: 7 })).toBe(owned);
    expect(findGearForCatalogItem({ items: [owned, deleted], catalogItemId: 8 })).toBeUndefined();
    expect(findGearForCatalogItem({ items: [owned], catalogItemId: null })).toBeUndefined();
    expect(findGearForCatalogItem({ items: undefined, catalogItemId: 7 })).toBeUndefined();
  });
});

describe('isGearInPack', () => {
  it('uses server links or unsynced local pack items', () => {
    const linked = { ...tent, packIds: ['p1'] };
    expect(isGearInPack({ gear: linked, packId: 'p1', packItems: [] })).toBe(true);
    const local = { packId: 'p2', gearItemId: 'tent', deleted: false };
    expect(isGearInPack({ gear: tent, packId: 'p2', packItems: [local] })).toBe(true);
    expect(
      isGearInPack({ gear: tent, packId: 'p2', packItems: [{ ...local, deleted: true }] }),
    ).toBe(false);
  });
});

describe('optimistic edits', () => {
  it('upserts, patches, removes and links', () => {
    expect(upsertGear({ items: undefined, item: tent })).toEqual([tent]);
    const renamed = { ...tent, name: 'Tarp' };
    expect(upsertGear({ items: [tent, stove], item: renamed })).toEqual([renamed, stove]);
    expect(
      patchGear({ items: [tent, stove], ids: ['stove'], patch: { quantity: 2 } })[1]?.quantity,
    ).toBe(2);
    expect(patchGear({ items: undefined, ids: ['x'], patch: {} })).toEqual([]);
    expect(removeGear({ items: [tent, stove], ids: ['tent'] })).toEqual([stove]);
    expect(removeGear({ items: undefined, ids: ['tent'] })).toEqual([]);
    const linked = linkGearToPack({ items: [tent, stove], gearIds: ['tent'], packId: 'p1' });
    expect(linked[0]?.packIds).toEqual(['p1']);
    expect(linked[1]?.packIds).toEqual([]);
    expect(linkGearToPack({ items: linked, gearIds: ['tent'], packId: 'p1' })[0]?.packIds).toEqual([
      'p1',
    ]);
    expect(linkGearToPack({ items: undefined, gearIds: ['tent'], packId: 'p1' })).toEqual([]);
  });
  it('builds a complete active row with defaults', () => {
    expect(
      buildOptimisticGear({
        id: 'n',
        userId: 'u',
        now: 'now',
        fields: { name: 'N', weight: 1, weightUnit: 'oz' },
      }),
    ).toMatchObject({
      status: 'active',
      quantity: 1,
      packIds: [],
      deleted: false,
      createdAt: 'now',
    });
  });
});

describe('sortGear tie-breaks', () => {
  it('falls back to name when category, brand or date tie', () => {
    const a = gear({ id: 'a', name: 'Alpha', category: 'X', brand: 'Y' });
    const b = gear({ id: 'b', name: 'Bravo', category: 'X', brand: 'Y' });
    expect(sortGear({ items: [b, a], sort: 'category' }).map((g) => g.id)).toEqual(['a', 'b']);
    expect(sortGear({ items: [b, a], sort: 'brand' }).map((g) => g.id)).toEqual(['a', 'b']);
    expect(sortGear({ items: [b, a], sort: 'dateAdded' }).map((g) => g.id)).toEqual(['a', 'b']);
  });
});

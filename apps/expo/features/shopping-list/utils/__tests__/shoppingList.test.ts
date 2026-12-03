import type { ShoppingListItem } from '@packrat/schemas/shoppingList';
import { describe, expect, it } from 'vitest';
import {
  buildOptimisticShoppingItem,
  estimatedTotal,
  findShoppingItemForCatalog,
  groupShoppingByCategory,
  matchesShoppingQuery,
  patchShoppingItems,
  removeShoppingItems,
  rowCost,
  sortShoppingItems,
  splitShoppingList,
  toBuyCount,
  upsertShoppingItem,
} from '../shoppingList';

const item = (over: Partial<ShoppingListItem> & { id: string }): ShoppingListItem =>
  buildOptimisticShoppingItem({
    id: over.id,
    userId: 'u1',
    now: over.createdAt ?? '2026-01-01T00:00:00.000Z',
    fields: { name: over.id, ...over },
  });

const quilt = item({
  id: 'quilt',
  name: 'Quilt',
  category: 'Sleep',
  estimatedPrice: 300,
  brand: 'Enlightened',
  createdAt: '2026-01-03T00:00:00.000Z',
});
const spork = item({
  id: 'spork',
  name: 'spork',
  category: 'Kitchen',
  estimatedPrice: 10,
  quantity: 2,
  notes: 'titanium',
  catalogItemId: 4,
  createdAt: '2026-01-02T00:00:00.000Z',
});
const tape = item({ id: 'tape', name: 'Tape' });
const boughtOld = item({ id: 'old', purchasedAt: '2026-02-01T00:00:00.000Z', catalogItemId: 5 });
const boughtNew = item({ id: 'new', purchasedAt: '2026-03-01T00:00:00.000Z' });
const deleted = item({ id: 'del', deleted: true, catalogItemId: 6 });
const all = [quilt, spork, tape, boughtOld, boughtNew, deleted];

describe('matchesShoppingQuery', () => {
  it('matches name, brand and notes', () => {
    expect(matchesShoppingQuery(quilt, 'enlight')).toBe(true);
    expect(matchesShoppingQuery(spork, 'TITAN')).toBe(true);
    expect(matchesShoppingQuery(spork, 'quilt')).toBe(false);
    expect(matchesShoppingQuery(spork, ' ')).toBe(true);
  });
});

describe('splitShoppingList', () => {
  it('drops deleted rows and orders purchases newest first', () => {
    const { toBuy, purchased } = splitShoppingList(all);
    expect(toBuy.map((i) => i.id)).toEqual(['quilt', 'spork', 'tape']);
    expect(purchased.map((i) => i.id)).toEqual(['new', 'old']);
    expect(splitShoppingList(undefined)).toEqual({ toBuy: [], purchased: [] });
    expect(toBuyCount(all)).toBe(3);
  });
});

describe('rowCost and estimatedTotal', () => {
  it('multiplies by quantity and skips unpriced rows', () => {
    expect(rowCost(spork)).toBe(20);
    expect(rowCost(tape)).toBeNull();
    expect(estimatedTotal([quilt, spork, tape])).toBe(320);
  });
});

describe('sortShoppingItems', () => {
  const items = [quilt, spork, tape];
  it('sorts by category with blanks last', () => {
    expect(sortShoppingItems(items, 'category').map((i) => i.id)).toEqual([
      'spork',
      'quilt',
      'tape',
    ]);
  });
  it('sorts cheapest first, unpriced last', () => {
    expect(sortShoppingItems(items, 'price').map((i) => i.id)).toEqual(['spork', 'quilt', 'tape']);
    expect(
      sortShoppingItems([tape, item({ id: 'a', name: 'A' })], 'price').map((i) => i.id),
    ).toEqual(['a', 'tape']);
    expect(
      sortShoppingItems([item({ id: 'b', name: 'B', estimatedPrice: 5 }), spork], 'price').map(
        (i) => i.id,
      ),
    ).toEqual(['b', 'spork']);
  });
  it('sorts by name and by newest', () => {
    expect(sortShoppingItems(items, 'name').map((i) => i.id)).toEqual(['quilt', 'spork', 'tape']);
    expect(sortShoppingItems(items, 'dateAdded').map((i) => i.id)).toEqual([
      'quilt',
      'spork',
      'tape',
    ]);
  });
});

describe('groupShoppingByCategory', () => {
  it('groups alphabetically, uncategorized last', () => {
    const groups = groupShoppingByCategory([
      tape,
      quilt,
      spork,
      item({ id: 'pot', category: 'Kitchen' }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(['Kitchen', 'Sleep', '']);
    expect(groups[0]?.data.map((i) => i.id)).toEqual(['spork', 'pot']);
  });
});

describe('findShoppingItemForCatalog', () => {
  it('finds only live, unbought entries', () => {
    expect(findShoppingItemForCatalog(all, 4)).toBe(spork);
    expect(findShoppingItemForCatalog(all, 5)).toBeUndefined();
    expect(findShoppingItemForCatalog(all, 6)).toBeUndefined();
    expect(findShoppingItemForCatalog(all, null)).toBeUndefined();
    expect(findShoppingItemForCatalog(undefined, 4)).toBeUndefined();
  });
});

describe('optimistic edits', () => {
  it('upserts, patches and removes', () => {
    expect(upsertShoppingItem(undefined, tape)).toEqual([tape]);
    const renamed = { ...tape, name: 'Duct tape' };
    expect(upsertShoppingItem([quilt, tape], renamed)).toEqual([quilt, renamed]);
    expect(
      patchShoppingItems({ items: [quilt, tape], ids: ['tape'], patch: { quantity: 4 } })[1]
        ?.quantity,
    ).toBe(4);
    expect(patchShoppingItems({ items: undefined, ids: ['x'], patch: {} })).toEqual([]);
    expect(removeShoppingItems([quilt, tape], ['quilt'])).toEqual([tape]);
    expect(removeShoppingItems(undefined, ['quilt'])).toEqual([]);
  });
});

describe('sortShoppingItems tie-breaks', () => {
  const a = item({ id: 'a', name: 'Alpha', category: null, estimatedPrice: 5 });
  const b = item({ id: 'b', name: 'Bravo', category: null, estimatedPrice: 5 });
  const c = item({ id: 'c', name: 'Charlie', estimatedPrice: 1 });
  it('falls back to name when the sort key ties', () => {
    expect(sortShoppingItems([b, a], 'category').map((i) => i.id)).toEqual(['a', 'b']);
    expect(sortShoppingItems([b, a], 'price').map((i) => i.id)).toEqual(['a', 'b']);
    expect(sortShoppingItems([b, a], 'dateAdded').map((i) => i.id)).toEqual(['a', 'b']);
    expect(
      sortShoppingItems([tape, c, item({ id: 'z', name: 'Zed' })], 'price').map((i) => i.id),
    ).toEqual(['c', 'tape', 'z']);
  });
  it('groups uncategorized items together, after named groups', () => {
    expect(groupShoppingByCategory([a, quilt, b]).map((g) => g.key)).toEqual(['Sleep', '']);
  });
  it('orders purchases without a date last', () => {
    const undated = { ...boughtNew, id: 'undated', purchasedAt: '' };
    expect(splitShoppingList([boughtOld, boughtNew]).purchased.map((i) => i.id)).toEqual([
      'new',
      'old',
    ]);
    expect(splitShoppingList([undated]).purchased).toEqual([]);
  });
});

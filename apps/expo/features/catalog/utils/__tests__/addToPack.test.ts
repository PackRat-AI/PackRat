import { describe, expect, it } from 'vitest';
import {
  categorySuggestions,
  clampQuantity,
  decimalInput,
  defaultCategory,
  findDuplicatePackItem,
  keepChars,
  orderPacksForPicker,
  packsHoldingCatalogItem,
} from '../addToPack';

const items = [
  { id: 'a', packId: 'p1', catalogItemId: 9, category: 'Shelter', deleted: false },
  { id: 'b', packId: 'p2', catalogItemId: 9, category: 'shelter', deleted: true },
  { id: 'c', packId: 'p3', catalogItemId: 9, category: 'Sleep', deleted: false },
  { id: 'd', packId: 'p1', catalogItemId: 2, category: 'Kitchen', deleted: false },
  { id: 'e', packId: 'p1', catalogItemId: null, category: ' ', deleted: false },
];

describe('packsHoldingCatalogItem', () => {
  it('collects packs with a live entry for the product', () => {
    expect([...packsHoldingCatalogItem({ packItems: items, catalogItemId: 9 })].sort()).toEqual([
      'p1',
      'p3',
    ]);
    expect(packsHoldingCatalogItem({ packItems: items, catalogItemId: null }).size).toBe(0);
  });
});

describe('findDuplicatePackItem', () => {
  it('finds the live entry in the given pack only', () => {
    expect(findDuplicatePackItem({ packItems: items, packId: 'p1', catalogItemId: 9 })?.id).toBe(
      'a',
    );
    expect(
      findDuplicatePackItem({ packItems: items, packId: 'p2', catalogItemId: 9 }),
    ).toBeUndefined();
    expect(
      findDuplicatePackItem({ packItems: items, packId: 'p1', catalogItemId: undefined }),
    ).toBeUndefined();
  });
});

describe('categorySuggestions', () => {
  it('puts catalog categories first, then the pack groups, de-duplicated', () => {
    expect(
      categorySuggestions({
        catalogCategories: ['Camping', 'Shelter'],
        packItems: items,
        packId: 'p1',
      }),
    ).toEqual(['Camping', 'Shelter', 'Kitchen']);
  });
  it('handles missing catalog categories and respects the limit', () => {
    expect(
      categorySuggestions({ catalogCategories: null, packItems: items, packId: 'p1', limit: 1 }),
    ).toEqual(['Shelter']);
  });
});

describe('defaultCategory', () => {
  it('uses the primary catalog category', () => {
    expect(defaultCategory([' Tents ', 'Camping'])).toBe('Tents');
    expect(defaultCategory(null)).toBe('');
    expect(defaultCategory([])).toBe('');
  });
});

describe('orderPacksForPicker', () => {
  const packs = [
    { id: '1', name: 'Bravo', localUpdatedAt: '2026-01-01T00:00:00.000Z' },
    { id: '2', name: 'Alpha', updatedAt: new Date('2026-02-01T00:00:00.000Z') },
    { id: '3', name: 'Charlie', createdAt: '2026-03-01T00:00:00.000Z' },
    { id: '4', name: 'alpine' },
    { id: '5', name: 'Able' },
  ];
  it('orders most recently edited first, undated by name', () => {
    expect(orderPacksForPicker({ packs }).map((p) => p.id)).toEqual(['3', '2', '1', '5', '4']);
  });
  it('filters by name', () => {
    expect(orderPacksForPicker({ packs, query: ' ALP ' }).map((p) => p.id)).toEqual(['2', '4']);
  });
});

describe('clampQuantity', () => {
  it('keeps the quantity between 1 and 999', () => {
    expect(clampQuantity(0)).toBe(1);
    expect(clampQuantity(2.7)).toBe(2);
    expect(clampQuantity(5000)).toBe(999);
    expect(clampQuantity('12a')).toBe(12);
    expect(clampQuantity('')).toBe(1);
  });
});

describe('keepChars', () => {
  it('keeps only the allowed characters, in order', () => {
    expect(keepChars({ value: 'a1b2-3', allowed: '0123456789' })).toBe('123');
  });

  it('returns an empty string when nothing is allowed', () => {
    expect(keepChars({ value: 'abc', allowed: '0123456789' })).toBe('');
  });
});

describe('decimalInput', () => {
  it('strips everything but digits and decimal separators', () => {
    expect(decimalInput('$12,50 g')).toBe('12,50');
    expect(decimalInput('1.5kg')).toBe('1.5');
  });
});

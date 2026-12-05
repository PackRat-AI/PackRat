import { describe, expect, it } from 'vitest';
import {
  BASE_WEIGHT_CLASS_LIMITS,
  classifyBaseWeight,
  computeWeightAnalysis,
  formatAnalysisWeight,
  formatShare,
  itemGrams,
  OTHER_SLICE,
  UNCATEGORIZED,
} from '../weightAnalysis';

type Item = Parameters<typeof itemGrams>[0];

let nextId = 0;
function item(overrides: Partial<Item> & { weight: number }): Item {
  nextId += 1;
  return {
    id: `i${nextId}`,
    name: `Item ${nextId}`,
    weightUnit: 'g',
    quantity: 1,
    category: 'Shelter',
    worn: false,
    consumable: false,
    ...overrides,
  };
}

describe('itemGrams', () => {
  it('multiplies by quantity and converts units', () => {
    expect(itemGrams(item({ weight: 2, weightUnit: 'kg', quantity: 3 }))).toBe(6000);
  });

  it('treats a missing or negative weight as zero', () => {
    expect(itemGrams(item({ weight: Number.NaN }))).toBe(0);
    expect(itemGrams(item({ weight: -5 }))).toBe(0);
  });
});

describe('classifyBaseWeight', () => {
  it('uses the 5, 10 and 20 lb thresholds', () => {
    expect(classifyBaseWeight(0)).toBe('superUltralight');
    expect(classifyBaseWeight(BASE_WEIGHT_CLASS_LIMITS.superUltralight - 1)).toBe(
      'superUltralight',
    );
    expect(classifyBaseWeight(BASE_WEIGHT_CLASS_LIMITS.superUltralight)).toBe('ultralight');
    expect(classifyBaseWeight(BASE_WEIGHT_CLASS_LIMITS.ultralight)).toBe('lightweight');
    expect(classifyBaseWeight(BASE_WEIGHT_CLASS_LIMITS.lightweight)).toBe('traditional');
  });
});

describe('computeWeightAnalysis', () => {
  const tent = item({ name: 'Tent', weight: 1000, category: 'Shelter' });
  const quilt = item({ name: 'Quilt', weight: 600, category: 'Sleep' });
  const boots = item({ name: 'Boots', weight: 900, category: 'Clothing', worn: true });
  const food = item({ name: 'Food', weight: 500, category: 'Food', consumable: true });
  const wornSnack = item({
    name: 'Snack',
    weight: 100,
    category: 'Food',
    worn: true,
    consumable: true,
  });

  it('splits base, worn, consumable and total; worn wins over consumable', () => {
    const result = computeWeightAnalysis({
      items: [tent, quilt, boots, food, wornSnack],
      includeWornAndConsumable: false,
    });
    expect(result.baseGrams).toBe(1600);
    expect(result.wornGrams).toBe(1000);
    expect(result.consumableGrams).toBe(500);
    expect(result.totalGrams).toBe(3100);
    expect(result.baseClass).toBe('superUltralight');
  });

  it('breaks down base gear only when worn and consumable are excluded', () => {
    const result = computeWeightAnalysis({
      items: [tent, quilt, boots, food],
      includeWornAndConsumable: false,
    });
    expect(result.analysedGrams).toBe(1600);
    expect(result.categories.map((c) => [c.name, c.grams])).toEqual([
      ['Shelter', 1000],
      ['Sleep', 600],
    ]);
    expect(result.categories[0]?.share).toBeCloseTo(0.625);
  });

  it('covers everything carried when worn and consumable are included', () => {
    const result = computeWeightAnalysis({
      items: [tent, quilt, boots, food],
      includeWornAndConsumable: true,
    });
    expect(result.analysedGrams).toBe(3000);
    expect(result.categories.map((c) => c.name)).toEqual(['Shelter', 'Clothing', 'Sleep', 'Food']);
  });

  it('sorts items inside a category heaviest first with their shares', () => {
    const stakes = item({ name: 'Stakes', weight: 100, category: 'Shelter' });
    const result = computeWeightAnalysis({
      items: [stakes, tent],
      includeWornAndConsumable: false,
    });
    const shelter = result.categories[0];
    expect(shelter?.items.map((w) => w.item.name)).toEqual(['Tent', 'Stakes']);
    expect(shelter?.items[0]?.shareOfCategory).toBeCloseTo(1000 / 1100);
    expect(shelter?.items[0]?.shareOfTotal).toBeCloseTo(1000 / 1100);
  });

  it('files items without a category under Uncategorized', () => {
    const loose = item({ weight: 50, category: '  ' });
    const result = computeWeightAnalysis({ items: [loose], includeWornAndConsumable: false });
    expect(result.categories[0]?.name).toBe(UNCATEGORIZED);
  });

  it('names the five heaviest categories and folds the rest into Other', () => {
    const items = [700, 600, 500, 400, 300, 200, 100].map((weight, index) =>
      item({ weight, category: `C${index}` }),
    );
    const result = computeWeightAnalysis({ items, includeWornAndConsumable: false });
    expect(result.slices.map((s) => [s.name, s.grams, s.isOther])).toEqual([
      ['C0', 700, false],
      ['C1', 600, false],
      ['C2', 500, false],
      ['C3', 400, false],
      ['C4', 300, false],
      [OTHER_SLICE, 300, true],
    ]);
  });

  it('names six categories rather than an Other slice holding just one', () => {
    const items = [600, 500, 400, 300, 200, 100].map((weight, index) =>
      item({ weight, category: `C${index}` }),
    );
    const result = computeWeightAnalysis({ items, includeWornAndConsumable: false });
    expect(result.slices).toHaveLength(6);
    expect(result.slices.some((s) => s.isOther)).toBe(false);
  });

  it('lists the five heaviest analysed items', () => {
    const items = [10, 60, 30, 50, 20, 40].map((weight) => item({ weight }));
    const result = computeWeightAnalysis({ items, includeWornAndConsumable: false });
    expect(result.heaviestItems.map((w) => w.grams)).toEqual([60, 50, 40, 30, 20]);
  });

  it('returns an empty breakdown for an empty pack', () => {
    const result = computeWeightAnalysis({ items: [], includeWornAndConsumable: true });
    expect(result.totalGrams).toBe(0);
    expect(result.categories).toEqual([]);
    expect(result.slices).toEqual([]);
    expect(result.heaviestItems).toEqual([]);
  });

  it('drops zero-weight categories from the slices', () => {
    const result = computeWeightAnalysis({
      items: [item({ weight: 0, category: 'Empty' }), tent],
      includeWornAndConsumable: false,
    });
    expect(result.slices.map((s) => s.name)).toEqual(['Shelter']);
    expect(result.categories.map((c) => c.name)).toEqual(['Shelter', 'Empty']);
  });
});

describe('formatAnalysisWeight', () => {
  it('shows grams below a kilogram and kilograms above', () => {
    expect(formatAnalysisWeight({ grams: 850.4, unit: 'kg' })).toBe('850 g');
    expect(formatAnalysisWeight({ grams: 1250, unit: 'kg' })).toBe('1.25 kg');
  });

  it('shows ounces below a pound and pounds above', () => {
    expect(formatAnalysisWeight({ grams: 226.796, unit: 'lb' })).toBe('8 oz');
    expect(formatAnalysisWeight({ grams: 4535.9237, unit: 'lb' })).toBe('10 lb');
  });

  it('treats invalid weights as zero', () => {
    expect(formatAnalysisWeight({ grams: Number.NaN, unit: 'kg' })).toBe('0 g');
    expect(formatAnalysisWeight({ grams: -3, unit: 'lb' })).toBe('0 oz');
  });
});

describe('formatShare', () => {
  it('rounds to a whole percent', () => {
    expect(formatShare(0.625)).toBe('63%');
    expect(formatShare(1)).toBe('100%');
  });

  it('shows a sliver as under one percent and nothing as zero', () => {
    expect(formatShare(0.001)).toBe('<1%');
    expect(formatShare(0)).toBe('0%');
    expect(formatShare(Number.NaN)).toBe('0%');
  });
});

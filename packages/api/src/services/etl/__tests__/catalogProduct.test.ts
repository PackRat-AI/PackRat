import type { NewCatalogItem } from '@packrat/db/schema';
import { describe, expect, it } from 'vitest';
import {
  catalogProductKey,
  extractWeightFromDescription,
  getCategoryWeightRange,
  groupItemsByProduct,
  normalizeCatalogWeight,
} from '../catalogProduct';

const listing = (sku: string, overrides: Partial<NewCatalogItem> = {}): NewCatalogItem => ({
  sku,
  name: 'FreeLite 2 Tent',
  productUrl: `https://example.com/${sku}`,
  brand: 'MSR',
  ...overrides,
});

describe('catalogProductKey', () => {
  it('ignores case, punctuation and spacing in the name', () => {
    expect(catalogProductKey({ brand: 'MSR', name: 'FreeLite™ 2-Person Tent' })).toBe(
      'msr|freelite2persontent',
    );
    expect(catalogProductKey({ brand: 'msr', name: 'freelite 2 person tent' })).toBe(
      'msr|freelite2persontent',
    );
  });

  it('ignores spacing and punctuation in the brand', () => {
    expect(catalogProductKey({ brand: 'Black-Diamond ', name: 'Spot 400' })).toBe(
      catalogProductKey({ brand: 'black diamond', name: 'Spot 400' }),
    );
  });

  it('drops non-ASCII characters rather than lower-casing them', () => {
    expect(catalogProductKey({ brand: 'KÜHL', name: 'Renegade™ Shorts' })).toBe(
      'khl|renegadeshorts',
    );
  });

  it('treats a missing brand as empty', () => {
    expect(catalogProductKey({ brand: null, name: 'Spork' })).toBe('|spork');
  });
});

describe('normalizeCatalogWeight', () => {
  it.each([
    [
      { weight: 1049, weightUnit: 'g' as const },
      { weight: 1049, weightUnit: 'g' },
    ],
    [
      { weight: 10, weightUnit: 'oz' as const },
      { weight: 283.5, weightUnit: 'g' },
    ],
    [
      { weight: 2, weightUnit: 'lb' as const },
      { weight: 907.18, weightUnit: 'g' },
    ],
    [
      { weight: 1.06, weightUnit: 'kg' as const },
      { weight: 1060, weightUnit: 'g' },
    ],
  ])('converts %o to grams', (input, expected) => {
    expect(normalizeCatalogWeight(input)).toEqual(expected);
  });

  it.each([
    { weight: 157, weightUnit: 'lb' as const },
    { weight: 1, weightUnit: 'g' as const },
    { weight: 0, weightUnit: 'g' as const },
    { weight: 500, weightUnit: null },
  ])('drops the implausible weight %o', (input) => {
    expect(normalizeCatalogWeight(input)).toEqual({ weight: null, weightUnit: null });
  });

  it('recovers weight from description for the #2735 FreeLite 2 specimen', () => {
    expect(
      normalizeCatalogWeight({
        name: 'FreeLite™ 2-Person Ultralight Backpacking Tent – Green',
        categories: ['Tents'],
        weight: 3038,
        weightUnit: 'g',
        description:
          'This ultralight tent weighs only 1.06 kg packaged. Minimum weight is 2 lbs. (0.91 kg).',
      }),
    ).toEqual({ weight: 907.18, weightUnit: 'g' });
  });

  it('drops implausible 2-person tent weight over 3 kg when description has no weight', () => {
    expect(
      normalizeCatalogWeight({
        name: 'FreeLite™ 2-Person Ultralight Backpacking Tent',
        categories: ['Tents'],
        weight: 3038,
        weightUnit: 'g',
        description: 'Ultralight shelter for two backpackers.',
      }),
    ).toEqual({ weight: null, weightUnit: null });
  });

  it('preserves legitimate multi-person car-camping tent weights', () => {
    expect(
      normalizeCatalogWeight({
        name: 'Basecamp 6-Person Car Camping Tent',
        categories: ['Tents'],
        weight: 8500,
        weightUnit: 'g',
      }),
    ).toEqual({ weight: 8500, weightUnit: 'g' });
  });

  it('rejects out-of-range category weights and accepts plausible ones', () => {
    // Raincover stored in lb (2 lb = 907.18 g > 600 g cap)
    expect(
      normalizeCatalogWeight({
        name: 'Backpack Raincover Small',
        categories: ['Backpacks', 'Raincovers'],
        weight: 2,
        weightUnit: 'lb',
      }),
    ).toEqual({ weight: null, weightUnit: null });

    // Raincover recovers grams from description when unit is wrong
    expect(
      normalizeCatalogWeight({
        name: 'Hi-Vis Raincover Small',
        categories: ['Raincovers'],
        weight: 157,
        weightUnit: 'lb',
        description: 'Weight: 157 g',
      }),
    ).toEqual({ weight: 157, weightUnit: 'g' });

    expect(
      normalizeCatalogWeight({
        name: 'Spot 400 Headlamp',
        categories: ['Headlamps'],
        weight: 1200,
        weightUnit: 'g',
      }),
    ).toEqual({ weight: null, weightUnit: null });
    expect(
      normalizeCatalogWeight({
        name: 'Spot 400 Headlamp',
        categories: ['Headlamps'],
        weight: 86,
        weightUnit: 'g',
      }),
    ).toEqual({ weight: 86, weightUnit: 'g' });

    expect(
      normalizeCatalogWeight({
        name: 'Sawyer Squeeze Water Filter',
        categories: ['Water Filters'],
        weight: 2500,
        weightUnit: 'g',
      }),
    ).toEqual({ weight: null, weightUnit: null });

    expect(
      normalizeCatalogWeight({
        name: 'PocketRocket 2 Stove',
        categories: ['Stoves'],
        weight: 3000,
        weightUnit: 'g',
      }),
    ).toEqual({ weight: null, weightUnit: null });

    expect(
      normalizeCatalogWeight({
        name: 'Exos 58 Backpack',
        categories: ['Backpacks'],
        weight: 8000,
        weightUnit: 'g',
      }),
    ).toEqual({ weight: null, weightUnit: null });
  });

  it('reconciles shipping-weight inflation inside category range against description', () => {
    expect(
      normalizeCatalogWeight({
        name: 'FreeLite 2 Tent',
        categories: ['Tents'],
        weight: 2400,
        weightUnit: 'g',
        description: 'Trail weight: 1.06 kg',
      }),
    ).toEqual({ weight: 1060, weightUnit: 'g' });
  });
});

describe('getCategoryWeightRange', () => {
  it('matches specific accessory categories before broader ones', () => {
    expect(
      getCategoryWeightRange({
        name: 'Hi-Vis Backpack Raincover',
        categories: ['Backpacks'],
      }),
    ).toEqual({ min: 15, max: 600 });
  });
});

describe('extractWeightFromDescription', () => {
  it('parses compound imperial and single-unit descriptions', () => {
    expect(extractWeightFromDescription({ description: 'Minimum weight: 2 lbs 5 oz' })).toBe(
      1048.93,
    );
    expect(
      extractWeightFromDescription({ description: 'This tent weighs only 1.06 kg on trail.' }),
    ).toBe(1060);
  });
});

describe('groupItemsByProduct', () => {
  it('collapses listings of one product and keeps every listing as an offer', () => {
    const groups = groupItemsByProduct({
      items: [
        listing('A', { color: 'Green', price: 499.95 }),
        listing('B', {
          name: 'FreeLite 2 tent',
          color: 'Red',
          price: 342,
          weight: 1049,
          weightUnit: 'g',
        }),
        listing('C', { brand: 'Big Agnes', name: 'Copper Spur' }),
      ],
    });

    expect(groups.map((g) => [g.productKey, g.offers.map((o) => o.sku)])).toEqual([
      ['msr|freelite2tent', ['A', 'B']],
      ['bigagnes|copperspur', ['C']],
    ]);
    expect(groups[0]?.product).toMatchObject({
      sku: 'A',
      color: 'Green',
      price: 499.95,
      weight: 1049,
      weightUnit: 'g',
      productKey: 'msr|freelite2tent',
    });
  });

  it('keeps a renamed listing with the product it is already stored under', () => {
    const groups = groupItemsByProduct({
      items: [
        listing('A', { name: 'FreeLite 2 Tent (2026)' }),
        listing('B', { name: 'FreeLite 2 Tent (2026)', color: 'Red' }),
      ],
      existingProductKeyBySku: new Map([['A', 'msr|freelite2tent']]),
    });

    expect(groups.map((g) => [g.productKey, g.offers.map((o) => o.sku)])).toEqual([
      ['msr|freelite2tent', ['A', 'B']],
    ]);
    expect(groups[0]?.product.productKey).toBe('msr|freelite2tent');
  });

  it('reconciles contradictory offer weights across duplicate listings', () => {
    const twoOffers = groupItemsByProduct({
      items: [
        listing('A', { weight: 2500, weightUnit: 'g', price: 499.95 }),
        listing('B', { weight: 1049, weightUnit: 'g', price: 342 }),
      ],
    });
    expect(twoOffers[0]?.product.weight).toBe(1049);

    const threeOffers = groupItemsByProduct({
      items: [
        listing('A', { weight: 2400, weightUnit: 'g' }),
        listing('B', { weight: 1049, weightUnit: 'g' }),
        listing('C', { weight: 1048.93, weightUnit: 'g' }),
      ],
    });
    expect(threeOffers[0]?.product.weight).toBe(1049);
  });
});

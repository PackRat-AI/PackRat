import { CatalogItemSchema } from '@packrat/schemas/catalog';
import { describe, expect, it } from 'vitest';

const baseRow = {
  id: 42,
  name: 'FreeLite 2 Tent',
  productUrl: 'https://example.com/freelite-2',
  sku: 'FREELITE-2',
  weight: 1049,
  weightUnit: 'g' as const,
  description: 'Ultralight tent',
  categories: ['Tents'],
  images: null,
  brand: 'MSR',
  model: null,
  ratingValue: 4.7,
  color: 'Green',
  size: null,
  price: 342,
  availability: 'in_stock' as const,
  seller: 'Moosejaw',
  productSku: null,
  material: null,
  currency: 'USD',
  condition: null,
  reviewCount: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
};

describe('CatalogItemSchema offers', () => {
  it('parses a catalog item with retailer offers', () => {
    const parsed = CatalogItemSchema.parse({
      ...baseRow,
      offers: [
        {
          id: 1,
          sku: 'FREELITE-2-MOOSEJAW',
          productUrl: 'https://moosejaw.com/freelite-2',
          price: 342,
          currency: 'USD',
          seller: 'Moosejaw',
          availability: 'in_stock',
          color: 'Green',
          size: '2P',
          condition: 'New',
          productSku: null,
        },
      ],
    });
    expect(parsed.offers).toHaveLength(1);
    expect(parsed.offers?.[0]?.seller).toBe('Moosejaw');
  });

  it('remains backward-compatible when offers is omitted', () => {
    const parsed = CatalogItemSchema.parse(baseRow);
    expect(parsed.offers).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../../types';
import { formatOfferSubtitle, summarizeCatalogOffers } from '../offers';

const baseItem: Pick<
  CatalogItem,
  | 'id'
  | 'productUrl'
  | 'seller'
  | 'brand'
  | 'price'
  | 'currency'
  | 'color'
  | 'size'
  | 'availability'
  | 'offers'
> = {
  id: 1,
  productUrl: 'https://rei.com/freelite-2',
  seller: 'REI',
  brand: 'MSR',
  price: 499.95,
  currency: 'USD',
  color: 'Green',
  size: null,
  availability: 'in_stock',
  offers: undefined,
};

describe('summarizeCatalogOffers', () => {
  it('sorts in-stock offers before out-of-stock, cheapest first, and counts distinct stores', () => {
    const summary = summarizeCatalogOffers({
      item: {
        ...baseItem,
        offers: [
          {
            id: 1,
            sku: 'A',
            productUrl: 'https://rei.com/a',
            price: 499.95,
            currency: 'USD',
            seller: 'REI',
            availability: 'in_stock',
            color: 'Green',
            size: null,
            condition: null,
            productSku: null,
          },
          {
            id: 2,
            sku: 'B',
            productUrl: 'https://backcountry.com/b',
            price: 299,
            currency: 'USD',
            seller: 'Backcountry',
            availability: 'out_of_stock',
            color: 'Red',
            size: null,
            condition: null,
            productSku: null,
          },
          {
            id: 3,
            sku: 'C',
            productUrl: 'https://moosejaw.com/c',
            price: 342,
            currency: 'USD',
            seller: 'Moosejaw',
            availability: 'in_stock',
            color: 'Green',
            size: '2P',
            condition: null,
            productSku: null,
          },
          {
            id: 4,
            sku: 'D',
            productUrl: 'https://rei.com/d',
            price: 449,
            currency: 'USD',
            seller: 'rei',
            availability: 'in_stock',
            color: 'Red',
            size: null,
            condition: null,
            productSku: null,
          },
        ],
      },
      fallbackSeller: 'Retailer',
    });

    expect(summary.storeCount).toBe(3);
    expect(summary.lowestPrice).toEqual({ value: 299, currency: 'USD' });
    expect(summary.listings.map((listing) => listing.id)).toEqual(['3', '4', '1', '2']);
  });

  it('falls back to the product row when offers are absent or empty', () => {
    const summary = summarizeCatalogOffers({
      item: { ...baseItem, offers: [] },
      fallbackSeller: 'Retailer',
    });

    expect(summary.storeCount).toBe(1);
    expect(summary.lowestPrice).toEqual({ value: 499.95, currency: 'USD' });
    expect(summary.listings).toEqual([
      {
        id: 'item-1',
        storeName: 'REI',
        productUrl: 'https://rei.com/freelite-2',
        price: 499.95,
        currency: 'USD',
        color: 'Green',
        size: null,
        availability: 'in_stock',
      },
    ]);
  });
});

describe('formatOfferSubtitle', () => {
  it('combines price, color/size, and availability', () => {
    expect(
      formatOfferSubtitle({
        listing: {
          id: '3',
          storeName: 'Moosejaw',
          productUrl: 'https://moosejaw.com/c',
          price: 342,
          currency: 'USD',
          color: 'Green',
          size: '2P',
          availability: 'in_stock',
        },
        formatPrice: ({ value }) => `$${value}`,
        availabilityLabels: {
          in_stock: 'In stock',
          out_of_stock: 'Out of stock',
          preorder: 'Pre-order',
        },
      }),
    ).toBe('$342 · Green · 2P · In stock');
  });
});

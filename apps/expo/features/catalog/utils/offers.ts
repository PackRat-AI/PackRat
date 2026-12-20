import type { CatalogItem, CatalogItemOffer } from '../types';

export type CatalogOfferListing = {
  id: string;
  storeName: string;
  productUrl: string;
  price: number | null;
  currency: string | null;
  color: string | null;
  size: string | null;
  availability: CatalogItemOffer['availability'];
};

export type CatalogOfferSummary = {
  listings: CatalogOfferListing[];
  storeCount: number;
  lowestPrice: { value: number; currency: string | null } | null;
};

const AVAILABILITY_RANK: Record<NonNullable<CatalogItemOffer['availability']>, number> = {
  in_stock: 0,
  preorder: 1,
  out_of_stock: 2,
};

function availabilityRank(availability: CatalogItemOffer['availability']): number {
  return availability ? AVAILABILITY_RANK[availability] : 1;
}

/**
 * Normalizes a catalog item's retailer offers (falling back to the product row
 * when `offers` is empty) and computes the store count and lowest price.
 */
export function summarizeCatalogOffers({
  item,
  fallbackSeller,
}: {
  item: Pick<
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
  >;
  fallbackSeller: string;
}): CatalogOfferSummary {
  const defaultStore = item.seller || item.brand || fallbackSeller;
  const rawOffers = item.offers ?? [];

  const listings: CatalogOfferListing[] =
    rawOffers.length > 0
      ? rawOffers.map((offer) => ({
          id: String(offer.id),
          storeName: offer.seller || defaultStore,
          productUrl: offer.productUrl,
          price: offer.price,
          currency: offer.currency ?? item.currency,
          color: offer.color,
          size: offer.size,
          availability: offer.availability,
        }))
      : item.productUrl
        ? [
            {
              id: `item-${item.id}`,
              storeName: defaultStore,
              productUrl: item.productUrl,
              price: item.price,
              currency: item.currency,
              color: item.color,
              size: item.size,
              availability: item.availability,
            },
          ]
        : [];

  const sorted = [...listings].sort((a, b) => {
    const availDiff = availabilityRank(a.availability) - availabilityRank(b.availability);
    if (availDiff !== 0) return availDiff;
    if (a.price !== null && b.price !== null) return a.price - b.price;
    if (a.price !== null) return -1;
    if (b.price !== null) return 1;
    return a.storeName.localeCompare(b.storeName);
  });
  const storeCount =
    sorted.length === 0
      ? 0
      : Math.max(1, new Set(sorted.map((listing) => listing.storeName.trim().toLowerCase())).size);

  let lowestPrice: { value: number; currency: string | null } | null = null;
  for (const listing of sorted) {
    if (listing.price !== null && (lowestPrice === null || listing.price < lowestPrice.value)) {
      lowestPrice = { value: listing.price, currency: listing.currency };
    }
  }

  return { listings: sorted, storeCount, lowestPrice };
}

/**
 * Formats price, colour/size variant details, and stock status for one offer row.
 */
export function formatOfferSubtitle({
  listing,
  formatPrice,
  availabilityLabels,
}: {
  listing: CatalogOfferListing;
  formatPrice: (opts: { value: number; currencyCode: string | null }) => string;
  availabilityLabels: Record<NonNullable<CatalogItemOffer['availability']>, string>;
}): string | undefined {
  const parts: string[] = [];
  if (listing.price !== null) {
    parts.push(formatPrice({ value: listing.price, currencyCode: listing.currency }));
  }
  const variant = [listing.color, listing.size].filter(Boolean).join(' · ');
  if (variant) parts.push(variant);
  if (listing.availability) {
    parts.push(availabilityLabels[listing.availability]);
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

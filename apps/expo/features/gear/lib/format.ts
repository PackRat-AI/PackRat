import { displayWeight } from '@packrat/units';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { useCallback } from 'react';

/** Grams in the user's preferred unit, e.g. "1.25 kg". */
export function useFormatGrams() {
  const { unit } = useWeightUnit();
  return useCallback(
    (grams: number) => `${Number(displayWeight({ grams, unit }).toFixed(2))} ${unit}`,
    [unit],
  );
}

const currency = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });

export function formatPrice({
  value,
  currencyCode,
}: {
  value: number;
  currencyCode?: string | null;
}): string {
  if (currencyCode && currencyCode !== 'USD') {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode }).format(
        value,
      );
    } catch {
      // An unknown currency code falls back to dollars, the catalog's default.
    }
  }
  return currency.format(value);
}

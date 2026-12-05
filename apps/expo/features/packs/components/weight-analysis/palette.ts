/**
 * Category colours for the weight breakdown, in slice order. Distinct in hue and lightness so
 * neighbouring segments separate in light and dark themes; Other is always neutral grey.
 */
export const CATEGORY_COLORS = Object.freeze([
  '#2563EB',
  '#0D9488',
  '#D97706',
  '#9333EA',
  '#E11D48',
  '#65A30D',
] as const);

export const OTHER_COLOR = '#9CA3AF';

export function categoryColor({ index, isOther }: { index: number; isOther: boolean }): string {
  if (isOther) return OTHER_COLOR;
  return CATEGORY_COLORS[index % CATEGORY_COLORS.length] ?? OTHER_COLOR;
}

export function getResponsiveColumns({
  width,
  minColumnWidth = 340,
  maxColumns = 3,
}: {
  width: number;
  minColumnWidth?: number;
  maxColumns?: number;
}): number {
  if (width <= 0 || minColumnWidth <= 0 || maxColumns <= 1) return 1;
  const computed = Math.floor(width / minColumnWidth);
  return Math.max(1, Math.min(maxColumns, computed));
}

export function getResponsiveCardWidth({
  width,
  ratio = 0.75,
  maxWidth = 420,
}: {
  width: number;
  ratio?: number;
  maxWidth?: number;
}): number {
  if (width <= 0) return 0;
  return Math.min(width * ratio, maxWidth);
}

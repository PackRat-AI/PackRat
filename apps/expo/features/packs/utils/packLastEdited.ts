type PackTimestamps = {
  localCreatedAt?: string | null;
  createdAt?: Date | string | null;
  localUpdatedAt?: string | null;
  updatedAt?: Date | string | null;
};

function time(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * When a pack was last touched: the latest of its creation and edit times. Adding, editing or
 * removing an item stamps the pack, so item changes count as edits to the pack.
 */
export function packLastEditedTime(pack: PackTimestamps): number {
  return Math.max(
    time(pack.localUpdatedAt),
    time(pack.updatedAt),
    time(pack.localCreatedAt),
    time(pack.createdAt),
  );
}

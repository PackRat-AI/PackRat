export type PackingProgress = { packed: number; total: number };

/**
 * Counts how many of a pack's current items are marked packed. The packed state can still hold
 * ids of items deleted since they were ticked, so only ids in `itemIds` count.
 */
export function computePackingProgress({
  itemIds,
  packedState,
}: {
  itemIds: readonly string[];
  packedState: Readonly<Record<string, boolean>> | null | undefined;
}): PackingProgress {
  const packed = packedState ? itemIds.filter((id) => packedState[id] === true).length : 0;
  return { packed, total: itemIds.length };
}

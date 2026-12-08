import { isObject, isString } from '@packrat/guards';

/**
 * Whether the `['pack', id]` query data belongs to the signed-in user.
 *
 * A fresh copy from Duplicate is seeded into that query before the synced store has pulled it down,
 * so this is the ownership signal for the gap between the two.
 */
export function isOwnSeededPack({
  pack,
  userId,
}: {
  pack: unknown;
  userId: string | undefined;
}): boolean {
  if (!userId || !isObject(pack) || !('userId' in pack)) return false;
  return isString(pack.userId) && pack.userId === userId;
}

/**
 * Whether the store holds enough of an owned pack to show it instead of the seeded query data:
 * at least as many items as the seeded copy. With no seeded copy there is nothing to wait for.
 */
export function storeHasSeededItems({
  storeItemCount,
  seededItemCount,
}: {
  storeItemCount: number;
  seededItemCount: number | undefined;
}): boolean {
  return seededItemCount === undefined || storeItemCount >= seededItemCount;
}

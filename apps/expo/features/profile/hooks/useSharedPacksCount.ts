/**
 * How many shared packs the hiker belongs to, for the profile header's third count.
 *
 * Returns `null` while the number is unknown, and the header hides the count rather than showing a
 * placeholder.
 *
 * TODO(shared-packs): read the count from `GET /api/shared-packs` once that endpoint ships. Until
 * then there is no source for it, so this always returns `null`.
 */
export function useSharedPacksCount(): number | null {
  return null;
}

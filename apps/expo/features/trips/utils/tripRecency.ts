/**
 * When a trip was created, for list order. A pending create has no server
 * `createdAt` yet; sorting that as zero puts the trip the user just saved
 * under every synced row. `localCreatedAt` is set at insert time.
 */
export function tripRecencyTime(trip: { createdAt?: string; localCreatedAt?: string }): number {
  const stamp = trip.createdAt || trip.localCreatedAt;
  if (!stamp) return 0;
  const time = new Date(stamp).getTime();
  return Number.isNaN(time) ? 0 : time;
}

import { isNumber, isString } from '@packrat/guards';

/**
 * Where a tapped push should land, from the ids the server puts in its data
 * payload (see packages/api/src/services/push/fcmClient.ts). FCM data values
 * arrive as strings. Returns null for a payload this build cannot route.
 */
export type NotificationRoute =
  | { pathname: '/shared-packs' }
  | { pathname: '/pack/[id]'; params: { id: string } }
  | { pathname: '/weather/[id]'; params: { id: string } }
  | { pathname: '/trip/[id]'; params: { id: string; reportId?: string } }
  | { pathname: '/feed/[id]'; params: { id: string } };

function idFrom(value: unknown): string | null {
  if (isNumber(value) && Number.isFinite(value)) return String(value);
  if (isString(value) && value.trim() !== '') return value.trim();
  return null;
}

export const SHARED_PACK_EVENTS = Object.freeze(['invited', 'accepted', 'removed'] as const);
export type SharedPackEvent = (typeof SHARED_PACK_EVENTS)[number];

/** The shared-pack event a push carries, or null when it is about something else. */
export function sharedPackEventOf(
  data: Record<string, unknown> | null | undefined,
): SharedPackEvent | null {
  const event = data?.sharedPackEvent;
  return isString(event) && (SHARED_PACK_EVENTS as readonly string[]).includes(event)
    ? (event as SharedPackEvent)
    : null;
}

export function notificationRoute(
  data: Record<string, unknown> | null | undefined,
): NotificationRoute | null {
  if (!data) return null;
  // Shared packs: an invite or a removal opens the Shared Packs screen (invites sit at its top);
  // an accepted invite opens the pack the new member joined.
  const sharedPackEvent = sharedPackEventOf(data);
  if (sharedPackEvent === 'accepted') {
    const packId = idFrom(data.packId);
    return packId
      ? { pathname: '/pack/[id]', params: { id: packId } }
      : { pathname: '/shared-packs' };
  }
  if (sharedPackEvent) return { pathname: '/shared-packs' };
  const postId = idFrom(data.postId);
  if (postId) return { pathname: '/feed/[id]', params: { id: postId } };
  const tripId = idFrom(data.tripId);
  if (tripId) {
    // A trail-report push also names the report, opened over its trip.
    const reportId = idFrom(data.reportId);
    return { pathname: '/trip/[id]', params: reportId ? { id: tripId, reportId } : { id: tripId } };
  }
  const weatherLocationId = idFrom(data.weatherLocationId);
  if (weatherLocationId) return { pathname: '/weather/[id]', params: { id: weatherLocationId } };
  return null;
}

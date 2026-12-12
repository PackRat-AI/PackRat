/** What every push carries, whichever gateway delivers it. The app routes a tap by the id present. */
export type PushPayload = {
  alert: { title: string; body: string };
  sound?: string;
  badge?: number;
} & (
  | { weatherLocationId: number }
  // reportId: a trail report on that trip, opened over it.
  | { tripId: string; reportId?: string }
  | { postId: number }
  // A shared-pack event; `invited` and `removed` open the Shared Packs screen, `accepted` the pack.
  | { packId: string; sharedPackEvent: SharedPackPushEvent }
);

export type SharedPackPushEvent = 'invited' | 'accepted' | 'removed';

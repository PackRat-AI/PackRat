const WHITESPACE = /\s+/;

/**
 * Pure formatting for shared-pack cards and member rows, kept out of components so it is tested.
 */

/**
 * The first `max` people, and how many more there are, for an overlapping avatar row. `total` is
 * the full head count when the list holds only some of them.
 */
export function avatarStack<T>({
  people,
  max,
  total,
}: {
  people: readonly T[];
  max: number;
  total?: number;
}): {
  visible: T[];
  overflow: number;
} {
  const limit = Math.max(0, Math.floor(max));
  const count = Math.max(people.length, total ?? 0);
  if (count <= limit) return { visible: [...people], overflow: 0 };
  // The "+N" bubble takes the last slot, so a full row never shows "+1".
  const shown = Math.min(people.length, Math.max(0, limit - 1));
  return { visible: people.slice(0, shown), overflow: count - shown };
}

/** One or two initials for an avatar without a photo. */
export function initialsFor(name: string): string {
  const words = name.trim().split(WHITESPACE).filter(Boolean);
  const first = words[0];
  if (!first) return '?';
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  const letters = last ? `${first[0]}${last[0]}` : first.slice(0, 1);
  return letters.toUpperCase();
}

/** The first name only, for compact lines like "Changed 2 hours ago by Sam". */
export function firstNameOf(name: string): string {
  return name.trim().split(WHITESPACE)[0] || name;
}

/** Who made the last change, from the viewer's point of view. */
export function lastChangedByLabel({
  lastChangedBy,
  myUserId,
}: {
  lastChangedBy: { userId: string; name: string } | null;
  myUserId: string | null | undefined;
}): { kind: 'you' } | { kind: 'person'; name: string } | { kind: 'none' } {
  if (!lastChangedBy) return { kind: 'none' };
  if (myUserId && lastChangedBy.userId === myUserId) return { kind: 'you' };
  return { kind: 'person', name: firstNameOf(lastChangedBy.name) };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normalises an email the way the API does, or returns null when it cannot be an address. */
export function normalizeInviteEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  if (email.length === 0 || email.length > 320) return null;
  return EMAIL_PATTERN.test(email) ? email : null;
}

/** Maps each item's adder to a first name, for "Added by Sam" under items in a shared pack. */
export function addedByLookup({
  people,
  myUserId,
}: {
  people: ReadonlyArray<{ userId: string; name: string }>;
  myUserId: string | null | undefined;
}): (
  userId: string | number | null | undefined,
) => { kind: 'you' } | { kind: 'person'; name: string } | null {
  const names = new Map(people.map((person) => [person.userId, firstNameOf(person.name)]));
  return (userId) => {
    if (userId === null || userId === undefined) return null;
    const id = String(userId);
    if (myUserId && id === myUserId) return { kind: 'you' };
    const name = names.get(id);
    return name ? { kind: 'person', name } : null;
  };
}

/** Total shared packs across both lists, or null until both are known. */
export function sharedPacksTotal({
  withMe,
  byMe,
}: {
  withMe: readonly unknown[] | undefined;
  byMe: readonly unknown[] | undefined;
}): number | null {
  if (!withMe || !byMe) return null;
  return withMe.length + byMe.length;
}

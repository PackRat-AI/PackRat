/**
 * Pure helpers behind the gap analysis screen: the trip-context options, how a trip length maps to
 * the days the analysis is asked about, and how suggestions are grouped and pre-selected.
 * Covered by `__tests__/gapAnalysis.test.ts`.
 */

import type { PackCategory } from '@packrat/constants';
import type { TripActivity } from '@packrat/schemas/trips';

export type GapPriority = 'must-have' | 'nice-to-have' | 'optional';

export interface GapLike {
  suggestion: string;
  priority?: GapPriority;
}

/** Activities a trip can be checked for: the trip activities, less "other". */
export const GAP_ACTIVITIES = Object.freeze([
  'hiking',
  'backpacking',
  'camping',
  'climbing',
  'mountaineering',
  'paddling',
  'skiing',
  'biking',
] as const satisfies readonly TripActivity[]);

export type GapActivity = (typeof GAP_ACTIVITIES)[number];

export const TRIP_LENGTHS = Object.freeze(['day', 'overnight', 'fewNights', 'week'] as const);

export type TripLength = (typeof TRIP_LENGTHS)[number];

/** Days sent with the analysis for each trip length. */
export const TRIP_LENGTH_DAYS = Object.freeze({
  day: 1,
  overnight: 2,
  fewNights: 4,
  week: 7,
} as const satisfies Record<TripLength, number>);

export const DEFAULT_TRIP_LENGTH: TripLength = 'overnight';

/** The activity a pack's own category implies, falling back to hiking. */
export function activityForPack(category: PackCategory | null | undefined): GapActivity {
  if (category === 'water sports') return 'paddling';
  const match = GAP_ACTIVITIES.find((activity) => activity === category);
  return match ?? 'hiking';
}

/** A trip's planned activity, when it is one gap analysis checks for. */
export function activityForTrip(activity: TripActivity | null | undefined): GapActivity | null {
  return GAP_ACTIVITIES.find((value) => value === activity) ?? null;
}

const DAY_MS = 86_400_000;

/** The trip length a trip's dates add up to, by nights away. Null without a start date. */
export function tripLengthForDates({
  startDate,
  endDate,
}: {
  startDate?: string | null;
  endDate?: string | null;
}): TripLength | null {
  if (!startDate) return null;
  const start = Date.parse(startDate.slice(0, 10));
  const end = endDate ? Date.parse(endDate.slice(0, 10)) : start;
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const nights = Math.max(0, Math.round((end - start) / DAY_MS));
  if (nights === 0) return 'day';
  if (nights === 1) return 'overnight';
  if (nights <= 3) return 'fewNights';
  return 'week';
}

/** Order the result sections appear in. A suggestion with no priority reads as optional. */
export const GAP_SECTIONS = Object.freeze(['must-have', 'nice-to-have', 'optional'] as const);

export interface GapSection<T> {
  priority: GapPriority;
  /** Each gap with its index in the original list, which is its stable key on screen. */
  gaps: Array<{ gap: T; index: number }>;
}

/** Groups suggestions by priority in section order, dropping empty sections. */
export function groupGapsByPriority<T extends GapLike>(gaps: readonly T[]): GapSection<T>[] {
  return GAP_SECTIONS.map((priority) => ({
    priority,
    gaps: gaps
      .map((gap, index) => ({ gap, index }))
      .filter(({ gap }) => (gap.priority ?? 'optional') === priority),
  })).filter((section) => section.gaps.length > 0);
}

/** Essentials start ticked; everything else waits for the user. */
export function initiallySelected(gaps: readonly GapLike[]): Set<number> {
  const selected = new Set<number>();
  gaps.forEach((gap, index) => {
    if (gap.priority === 'must-have') selected.add(index);
  });
  return selected;
}

/** The analysis date: today, as YYYY-MM-DD. */
export function todayIsoDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

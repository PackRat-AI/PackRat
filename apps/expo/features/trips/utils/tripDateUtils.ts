import { differenceInCalendarDays, format } from 'date-fns';
import type { TranslationFunction } from 'expo-app/lib/i18n/types';
import { parseLocalDate } from 'expo-app/lib/utils/dateUtils';

export function countdownLabel({
  dateString,
  t,
}: {
  dateString: string;
  t: TranslationFunction;
}): string {
  const parsed = parseLocalDate(dateString);
  if (!parsed) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = differenceInCalendarDays(parsed, today);
  if (days === 0) return t('trips.today');
  if (days === 1) return t('trips.tomorrow');
  return t('trips.inDays', { count: days });
}

export function formatDateRange({ start, end }: { start?: string; end?: string }): string {
  if (!start) return '';
  const s = parseLocalDate(start);
  const e = end ? parseLocalDate(end) : null;
  const formatted = s ? format(s, 'MMM d') : '';
  if (!e) return formatted;
  return `${formatted} – ${format(e, 'MMM d, yyyy')}`;
}

type DatedTrip = { startDate?: string; endDate?: string };

function startOfToday(now: Date): Date {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return today;
}

/** The last calendar day a trip occupies: its end date, else its start date. */
function lastTripDay(trip: DatedTrip): Date | null {
  const last = parseLocalDate(trip.endDate ?? '') ?? parseLocalDate(trip.startDate ?? '');
  return last ? startOfToday(last) : null;
}

/**
 * A trip is underway from its start date through its end date, inclusive. A trip with no end
 * date is underway only on its start date.
 */
export function isTripUnderway({
  trip,
  now = new Date(),
}: {
  trip: DatedTrip;
  now?: Date;
}): boolean {
  const parsedStart = parseLocalDate(trip.startDate ?? '');
  const start = parsedStart ? startOfToday(parsedStart) : null;
  const last = lastTripDay(trip);
  if (!start || !last) return false;
  const today = startOfToday(now);
  return start <= today && last >= today;
}

/**
 * Splits trips into Upcoming (soonest first) and Past (most recent first). A trip stays upcoming
 * until its last day has passed, so one in progress is still upcoming. An undated trip has not
 * happened yet, so it is upcoming, after every dated one.
 */
export function splitTripsByTiming<T extends DatedTrip>({
  trips,
  now = new Date(),
}: {
  trips: readonly T[];
  now?: Date;
}): { upcoming: T[]; past: T[] } {
  const today = startOfToday(now);
  const upcoming: Array<{ trip: T; index: number }> = [];
  const past: Array<{ trip: T; index: number }> = [];
  for (const [index, trip] of trips.entries()) {
    const last = lastTripDay(trip);
    if (last && last < today) past.push({ trip, index });
    else upcoming.push({ trip, index });
  }
  const startTime = (trip: T) => parseLocalDate(trip.startDate ?? '')?.getTime();
  // Same start day keeps the caller's order. useTrips passes newest first.
  upcoming.sort((a, b) => {
    const ta = startTime(a.trip);
    const tb = startTime(b.trip);
    if (ta === undefined) return tb === undefined ? a.index - b.index : 1;
    if (tb === undefined) return -1;
    if (ta !== tb) return ta - tb;
    return a.index - b.index;
  });
  past.sort((a, b) => {
    const diff = (lastTripDay(b.trip)?.getTime() ?? 0) - (lastTripDay(a.trip)?.getTime() ?? 0);
    return diff === 0 ? a.index - b.index : diff;
  });
  return { upcoming: upcoming.map((item) => item.trip), past: past.map((item) => item.trip) };
}

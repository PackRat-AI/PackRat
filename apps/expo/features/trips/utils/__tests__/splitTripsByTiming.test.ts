import { describe, expect, it } from 'vitest';
import { isTripUnderway, splitTripsByTiming } from '../tripDateUtils';

const now = new Date('2026-06-10T15:00:00');

describe('splitTripsByTiming', () => {
  it('puts trips whose last day has passed in past, most recent first', () => {
    const trips = [
      { id: 'a', startDate: '2026-05-01', endDate: '2026-05-03' },
      { id: 'b', startDate: '2026-06-01', endDate: '2026-06-09' },
    ];
    const { upcoming, past } = splitTripsByTiming({ trips, now });
    expect(upcoming).toEqual([]);
    expect(past.map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('keeps a trip in progress and future trips upcoming, soonest first', () => {
    const trips = [
      { id: 'later', startDate: '2026-08-01' },
      { id: 'underway', startDate: '2026-06-08', endDate: '2026-06-12' },
      { id: 'soon', startDate: '2026-06-20', endDate: '2026-06-22' },
    ];
    const { upcoming, past } = splitTripsByTiming({ trips, now });
    expect(upcoming.map((t) => t.id)).toEqual(['underway', 'soon', 'later']);
    expect(past).toEqual([]);
  });

  it('treats a trip ending today as upcoming', () => {
    const { upcoming } = splitTripsByTiming({
      trips: [{ startDate: '2026-06-08', endDate: '2026-06-10' }],
      now,
    });
    expect(upcoming).toHaveLength(1);
  });

  it('keeps the caller order when upcoming trips start on the same day', () => {
    const trips = [
      { id: 'newer', startDate: '2026-12-27', endDate: '2027-01-03' },
      { id: 'older', startDate: '2026-12-27', endDate: '2027-01-03' },
    ];
    const { upcoming } = splitTripsByTiming({ trips, now });
    expect(upcoming.map((t) => t.id)).toEqual(['newer', 'older']);
  });

  it('lists undated trips as upcoming after dated ones', () => {
    const trips = [{ id: 'undated' }, { id: 'dated', startDate: '2026-07-01' }];
    const { upcoming } = splitTripsByTiming({ trips, now });
    expect(upcoming.map((t) => t.id)).toEqual(['dated', 'undated']);
  });

  it('does not mutate the input array', () => {
    const trips = [
      { id: 'b', startDate: '2026-07-02' },
      { id: 'a', startDate: '2026-07-01' },
    ];
    splitTripsByTiming({ trips, now });
    expect(trips.map((t) => t.id)).toEqual(['b', 'a']);
  });
});

describe('isTripUnderway', () => {
  it('is true between start and end inclusive', () => {
    expect(isTripUnderway({ trip: { startDate: '2026-06-10', endDate: '2026-06-12' }, now })).toBe(
      true,
    );
    expect(isTripUnderway({ trip: { startDate: '2026-06-08', endDate: '2026-06-10' }, now })).toBe(
      true,
    );
  });

  it('is false before the start or after the end', () => {
    expect(isTripUnderway({ trip: { startDate: '2026-06-11', endDate: '2026-06-12' }, now })).toBe(
      false,
    );
    expect(isTripUnderway({ trip: { startDate: '2026-06-01', endDate: '2026-06-09' }, now })).toBe(
      false,
    );
  });

  it('is true only on the start day when there is no end date', () => {
    expect(isTripUnderway({ trip: { startDate: '2026-06-10' }, now })).toBe(true);
    expect(isTripUnderway({ trip: { startDate: '2026-06-09' }, now })).toBe(false);
  });

  it('is false for an undated trip', () => {
    expect(isTripUnderway({ trip: {}, now })).toBe(false);
  });
});

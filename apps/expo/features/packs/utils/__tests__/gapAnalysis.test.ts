import { describe, expect, it } from 'vitest';
import {
  activityForPack,
  activityForTrip,
  GAP_ACTIVITIES,
  groupGapsByPriority,
  initiallySelected,
  TRIP_LENGTH_DAYS,
  todayIsoDate,
  tripLengthForDates,
} from '../gapAnalysis';

describe('activityForPack', () => {
  it('uses the pack category when it is a kind of trip', () => {
    expect(activityForPack('backpacking')).toBe('backpacking');
    expect(activityForPack('skiing')).toBe('skiing');
  });

  it('reads water sports as paddling', () => {
    expect(activityForPack('water sports')).toBe('paddling');
  });

  it('falls back to hiking for custom, missing or environment-only categories', () => {
    expect(activityForPack('custom')).toBe('hiking');
    expect(activityForPack('desert')).toBe('hiking');
    expect(activityForPack(null)).toBe('hiking');
    expect(activityForPack(undefined)).toBe('hiking');
  });

  it('never offers other as an activity', () => {
    expect(GAP_ACTIVITIES).not.toContain('other');
  });
});

describe('activityForTrip', () => {
  it('uses the trip activity when gap analysis checks for it', () => {
    expect(activityForTrip('paddling')).toBe('paddling');
  });

  it('gives nothing for other or a trip without an activity', () => {
    expect(activityForTrip('other')).toBeNull();
    expect(activityForTrip(null)).toBeNull();
    expect(activityForTrip(undefined)).toBeNull();
  });
});

describe('tripLengthForDates', () => {
  it('maps nights away to a trip length', () => {
    expect(tripLengthForDates({ startDate: '2026-12-20', endDate: '2026-12-20' })).toBe('day');
    expect(tripLengthForDates({ startDate: '2026-12-20', endDate: '2026-12-21' })).toBe(
      'overnight',
    );
    expect(tripLengthForDates({ startDate: '2026-12-20', endDate: '2026-12-23' })).toBe(
      'fewNights',
    );
    expect(tripLengthForDates({ startDate: '2026-12-20', endDate: '2026-12-24' })).toBe('week');
  });

  it('reads full timestamps by calendar day', () => {
    expect(
      tripLengthForDates({
        startDate: '2026-12-20T08:00:00.000Z',
        endDate: '2026-12-21T20:00:00.000Z',
      }),
    ).toBe('overnight');
  });

  it('treats a missing end date as a day trip', () => {
    expect(tripLengthForDates({ startDate: '2026-12-20' })).toBe('day');
  });

  it('gives nothing without a usable start date', () => {
    expect(tripLengthForDates({ endDate: '2026-12-20' })).toBeNull();
    expect(tripLengthForDates({ startDate: 'soon' })).toBeNull();
  });
});

describe('TRIP_LENGTH_DAYS', () => {
  it('asks about longer trips for longer lengths', () => {
    expect([
      TRIP_LENGTH_DAYS.day,
      TRIP_LENGTH_DAYS.overnight,
      TRIP_LENGTH_DAYS.fewNights,
      TRIP_LENGTH_DAYS.week,
    ]).toEqual([1, 2, 4, 7]);
  });
});

describe('groupGapsByPriority', () => {
  const gaps = [
    { suggestion: 'Trekking poles', priority: 'nice-to-have' as const },
    { suggestion: 'Headlamp', priority: 'must-have' as const },
    { suggestion: 'Gaiters' },
    { suggestion: 'Water filter', priority: 'must-have' as const },
  ];

  it('orders sections essential, recommended, optional and keeps original indices', () => {
    expect(groupGapsByPriority(gaps)).toEqual([
      {
        priority: 'must-have',
        gaps: [
          { gap: gaps[1], index: 1 },
          { gap: gaps[3], index: 3 },
        ],
      },
      { priority: 'nice-to-have', gaps: [{ gap: gaps[0], index: 0 }] },
      { priority: 'optional', gaps: [{ gap: gaps[2], index: 2 }] },
    ]);
  });

  it('drops sections with nothing in them', () => {
    const sections = groupGapsByPriority([{ suggestion: 'Map', priority: 'must-have' as const }]);
    expect(sections.map((section) => section.priority)).toEqual(['must-have']);
  });

  it('returns no sections for no gaps', () => {
    expect(groupGapsByPriority([])).toEqual([]);
  });
});

describe('initiallySelected', () => {
  it('ticks only the essentials', () => {
    const selected = initiallySelected([
      { suggestion: 'Headlamp', priority: 'must-have' },
      { suggestion: 'Poles', priority: 'nice-to-have' },
      { suggestion: 'Filter', priority: 'must-have' },
      { suggestion: 'Gaiters' },
    ]);
    expect([...selected]).toEqual([0, 2]);
  });
});

describe('todayIsoDate', () => {
  it('formats the date as YYYY-MM-DD', () => {
    expect(todayIsoDate(new Date('2026-12-12T15:30:00Z'))).toBe('2026-12-12');
  });
});

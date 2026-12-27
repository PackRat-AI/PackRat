import { describe, expect, it } from 'vitest';
import { tripRecencyTime } from '../tripRecency';

describe('tripRecencyTime', () => {
  it('ranks a pending create by localCreatedAt so it is not older than synced trips', () => {
    const pending = { localCreatedAt: '2026-12-20T18:00:00.000Z' };
    const synced = {
      createdAt: '2026-12-01T00:00:00.000Z',
      localCreatedAt: '2026-12-01T00:00:00.000Z',
    };

    expect(tripRecencyTime(pending)).toBeGreaterThan(tripRecencyTime(synced));
  });

  it('uses the server createdAt when the trip has one', () => {
    expect(
      tripRecencyTime({
        createdAt: '2026-12-01T00:00:00.000Z',
        localCreatedAt: '2026-12-20T18:00:00.000Z',
      }),
    ).toBe(new Date('2026-12-01T00:00:00.000Z').getTime());
  });
});

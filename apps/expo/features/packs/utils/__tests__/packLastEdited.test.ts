import { describe, expect, it } from 'vitest';
import { packLastEditedTime } from '../packLastEdited';

describe('packLastEditedTime', () => {
  it('uses the latest of the creation and edit times', () => {
    expect(
      packLastEditedTime({
        createdAt: '2026-01-01T00:00:00Z',
        localCreatedAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-02-01T00:00:00Z',
        localUpdatedAt: '2026-03-01T00:00:00Z',
      }),
    ).toBe(Date.parse('2026-03-01T00:00:00Z'));
  });

  it('falls back to creation time for a never-edited pack', () => {
    expect(packLastEditedTime({ localCreatedAt: '2026-01-05T00:00:00Z' })).toBe(
      Date.parse('2026-01-05T00:00:00Z'),
    );
  });

  it('accepts Date values and ignores invalid ones', () => {
    expect(
      packLastEditedTime({ createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: 'nonsense' }),
    ).toBe(Date.parse('2026-01-01T00:00:00Z'));
  });

  it('is zero when the pack has no timestamps', () => {
    expect(packLastEditedTime({})).toBe(0);
  });
});

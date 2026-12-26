import { describe, expect, it } from 'vitest';
import { formatMemberSince } from '../formatMemberSince';

describe('formatMemberSince', () => {
  it('formats an ISO date as month and year', () => {
    expect(formatMemberSince({ createdAt: '2024-03-15T12:00:00.000Z', locale: 'en-US' })).toBe(
      'March 2024',
    );
  });

  it('accepts a Date', () => {
    expect(
      formatMemberSince({ createdAt: new Date(Date.UTC(2023, 10, 20, 12)), locale: 'en-US' }),
    ).toBe('November 2023');
  });

  it('returns null when the date is missing', () => {
    expect(formatMemberSince({ createdAt: null })).toBeNull();
    expect(formatMemberSince({ createdAt: undefined })).toBeNull();
    expect(formatMemberSince({ createdAt: '' })).toBeNull();
  });

  it('returns null when the date cannot be read', () => {
    expect(formatMemberSince({ createdAt: 'not a date' })).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { formatMemberSince } from '../formatMemberSince';

describe('formatMemberSince', () => {
  it('formats an ISO date as month and year', () => {
    expect(formatMemberSince('2024-03-15T12:00:00.000Z', 'en-US')).toBe('March 2024');
  });

  it('accepts a Date', () => {
    expect(formatMemberSince(new Date(Date.UTC(2023, 10, 20, 12)), 'en-US')).toBe('November 2023');
  });

  it('returns null when the date is missing', () => {
    expect(formatMemberSince(null)).toBeNull();
    expect(formatMemberSince(undefined)).toBeNull();
    expect(formatMemberSince('')).toBeNull();
  });

  it('returns null when the date cannot be read', () => {
    expect(formatMemberSince('not a date')).toBeNull();
  });
});

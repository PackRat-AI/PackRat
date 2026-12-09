import { describe, expect, it } from 'vitest';
import { notificationRoute, sharedPackEventOf } from '../notificationRoute';

describe('notificationRoute', () => {
  it('opens the forecast for a weather alert', () => {
    expect(notificationRoute({ weatherLocationId: '2801268' })).toEqual({
      pathname: '/weather/[id]',
      params: { id: '2801268' },
    });
  });

  it('accepts a numeric id', () => {
    expect(notificationRoute({ weatherLocationId: 42 })).toEqual({
      pathname: '/weather/[id]',
      params: { id: '42' },
    });
  });

  it('opens the trip for a trip reminder', () => {
    expect(notificationRoute({ tripId: 'trip-9' })).toEqual({
      pathname: '/trip/[id]',
      params: { id: 'trip-9' },
    });
  });

  it('opens a trail report over its trip', () => {
    expect(notificationRoute({ tripId: 'trip-9', reportId: 'rep-3' })).toEqual({
      pathname: '/trip/[id]',
      params: { id: 'trip-9', reportId: 'rep-3' },
    });
  });

  it('opens just the trip when the report id is blank', () => {
    expect(notificationRoute({ tripId: 'trip-9', reportId: ' ' })).toEqual({
      pathname: '/trip/[id]',
      params: { id: 'trip-9' },
    });
  });

  it('opens the post for a feed notification, ahead of any other id', () => {
    expect(notificationRoute({ postId: '7', tripId: 'trip-9' })).toEqual({
      pathname: '/feed/[id]',
      params: { id: '7' },
    });
  });

  it('ignores payloads it cannot route', () => {
    expect(notificationRoute(undefined)).toBeNull();
    expect(notificationRoute(null)).toBeNull();
    expect(notificationRoute({})).toBeNull();
    expect(notificationRoute({ weatherLocationId: '  ' })).toBeNull();
    expect(notificationRoute({ weatherLocationId: Number.NaN })).toBeNull();
    expect(notificationRoute({ weatherLocationId: { nested: true } })).toBeNull();
  });
});

describe('notificationRoute for shared packs', () => {
  it('opens the Shared Packs screen for an invite', () => {
    expect(notificationRoute({ packId: 'p1', sharedPackEvent: 'invited' })).toEqual({
      pathname: '/shared-packs',
    });
  });

  it('opens the pack when an invite is accepted', () => {
    expect(notificationRoute({ packId: 'p1', sharedPackEvent: 'accepted' })).toEqual({
      pathname: '/pack/[id]',
      params: { id: 'p1' },
    });
  });

  it('falls back to the Shared Packs screen for an accepted invite without a pack', () => {
    expect(notificationRoute({ sharedPackEvent: 'accepted' })).toEqual({
      pathname: '/shared-packs',
    });
  });

  it('opens the Shared Packs screen after a removal', () => {
    expect(notificationRoute({ packId: 'p1', sharedPackEvent: 'removed' })).toEqual({
      pathname: '/shared-packs',
    });
  });

  it('ignores an unknown shared-pack event', () => {
    expect(notificationRoute({ packId: 'p1', sharedPackEvent: 'edited' })).toBeNull();
  });
});

describe('sharedPackEventOf', () => {
  it('reads a known event', () => {
    expect(sharedPackEventOf({ sharedPackEvent: 'removed' })).toBe('removed');
  });

  it('returns null for other pushes and empty payloads', () => {
    expect(sharedPackEventOf({ tripId: 't1' })).toBeNull();
    expect(sharedPackEventOf(null)).toBeNull();
    expect(sharedPackEventOf({ sharedPackEvent: 3 })).toBeNull();
  });
});

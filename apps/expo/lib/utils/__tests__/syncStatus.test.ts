import { describe, expect, it } from 'vitest';
import { canSyncNow, isSyncSettled, resolveSyncStatus } from '../syncStatus';

const base = {
  isAuthenticated: true,
  isSignInExpired: false,
  isOnline: true,
  hasPendingChanges: false,
  isSyncing: false,
};

describe('resolveSyncStatus', () => {
  it('is device-only for a guest, whatever else is true', () => {
    expect(resolveSyncStatus({ ...base, isAuthenticated: false, hasPendingChanges: true })).toBe(
      'deviceOnly',
    );
  });

  it('asks for sign-in when the session has lapsed', () => {
    expect(resolveSyncStatus({ ...base, isSignInExpired: true, isOnline: false })).toBe(
      'signInNeeded',
    );
  });

  it('reports no connection before pending work', () => {
    expect(resolveSyncStatus({ ...base, isOnline: false, hasPendingChanges: true })).toBe(
      'offline',
    );
  });

  it('is saving while a sync runs or changes are pending', () => {
    expect(resolveSyncStatus({ ...base, isSyncing: true })).toBe('saving');
    expect(resolveSyncStatus({ ...base, hasPendingChanges: true })).toBe('saving');
  });

  it('treats unknown connectivity as online', () => {
    expect(resolveSyncStatus({ ...base, isOnline: null })).toBe('upToDate');
  });

  it('is up to date when nothing is waiting', () => {
    expect(resolveSyncStatus(base)).toBe('upToDate');
  });
});

describe('canSyncNow', () => {
  it('allows a sync only with an account, a sign-in and a connection', () => {
    expect(canSyncNow('upToDate')).toBe(true);
    expect(canSyncNow('saving')).toBe(true);
    expect(canSyncNow('offline')).toBe(false);
    expect(canSyncNow('signInNeeded')).toBe(false);
    expect(canSyncNow('deviceOnly')).toBe(false);
  });
});

describe('isSyncSettled', () => {
  const idle = { isGetting: false, isSetting: false, numPendingGets: 0, numPendingSets: 0 };

  it('is settled when every store is idle', () => {
    expect(isSyncSettled([idle, idle])).toBe(true);
  });

  it('treats a store that has never synced as idle', () => {
    expect(isSyncSettled([{}])).toBe(true);
  });

  it('waits while any store is still fetching', () => {
    expect(isSyncSettled([idle, { ...idle, isGetting: true }])).toBe(false);
    expect(isSyncSettled([idle, { ...idle, numPendingGets: 1 }])).toBe(false);
  });

  it('waits while any store is still saving', () => {
    expect(isSyncSettled([{ ...idle, isSetting: true }, idle])).toBe(false);
    expect(isSyncSettled([{ ...idle, numPendingSets: 2 }])).toBe(false);
  });
});

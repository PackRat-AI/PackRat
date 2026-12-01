import { describe, expect, it } from 'vitest';
import {
  clearActivePartition,
  GUEST_OWNER,
  hasLocalContent,
  hasVault,
  isNewAccount,
  isVaultKey,
  mergeStoredValue,
  NEW_ACCOUNT_WINDOW_MS,
  planSignIn,
  resolveLocalOwner,
  restoreVault,
  type SyncKeyValueStore,
  stashActivePartition,
  vaultKey,
} from '../accountPartitions';

function memoryStore(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const store: SyncKeyValueStore = {
    getAllKeysSync: () => [...map.keys()],
    getItemSync: (key) => map.get(key) ?? null,
    setItemSync: (key, value) => {
      map.set(key, value);
    },
    removeItemSync: (key) => map.delete(key),
  };
  return { store, snapshot: () => Object.fromEntries(map) };
}

const json = (value: unknown) => JSON.stringify(value);

describe('vault keys', () => {
  it('namespaces a key under its owner', () => {
    expect(vaultKey({ owner: 'u1', key: 'packs' })).toBe('vault:u1:packs');
    expect(isVaultKey('vault:u1:packs')).toBe(true);
    expect(isVaultKey('packs')).toBe(false);
  });
});

describe('stashActivePartition / restoreVault', () => {
  it('moves the active partition aside and back without loss', () => {
    const { store, snapshot } = memoryStore({
      packs: json({ p1: { id: 'p1' } }),
      packs__m: json({ pending: { p1: {} } }),
      user: json({ id: 'u1' }),
      'vault:u2:packs': json({ p2: { id: 'p2' } }),
    });

    expect(stashActivePartition({ store, owner: 'u1' })).toBe(3);
    expect(snapshot()).toEqual({
      'vault:u1:packs': json({ p1: { id: 'p1' } }),
      'vault:u1:packs__m': json({ pending: { p1: {} } }),
      'vault:u1:user': json({ id: 'u1' }),
      'vault:u2:packs': json({ p2: { id: 'p2' } }),
    });

    expect(restoreVault({ store, owner: 'u2' })).toBe(1);
    expect(snapshot().packs).toBe(json({ p2: { id: 'p2' } }));
    expect(hasVault({ store, owner: 'u2' })).toBe(false);
    expect(hasVault({ store, owner: 'u1' })).toBe(true);
  });

  it('merges into an existing vault instead of replacing it, keeping its queued changes', () => {
    const { store, snapshot } = memoryStore({
      packItems: json({ i2: { id: 'i2' } }),
      packItems__m: json({ lastSync: 9, pending: {} }),
      'vault:u1:packItems': json({ i1: { id: 'i1' } }),
      'vault:u1:packItems__m': json({ lastSync: 3, pending: { i1: { t: 1 } } }),
      'vault:u1:other': 'kept',
    });
    stashActivePartition({ store, owner: 'u1' });
    const state = snapshot();
    expect(JSON.parse(state['vault:u1:packItems'] ?? '')).toEqual({
      i1: { id: 'i1' },
      i2: { id: 'i2' },
    });
    expect(JSON.parse(state['vault:u1:packItems__m'] ?? '')).toEqual({
      lastSync: 9,
      pending: { i1: { t: 1 } },
    });
    expect(state['vault:u1:other']).toBe('kept');
    expect(state.packItems).toBeUndefined();
  });

  it('restores nothing when the owner has no vault', () => {
    const { store, snapshot } = memoryStore({ packs: json({}) });
    expect(restoreVault({ store, owner: GUEST_OWNER })).toBe(0);
    expect(snapshot()).toEqual({ packs: json({}) });
  });

  it('folds the active partition into the restored one', () => {
    const { store, snapshot } = memoryStore({
      packs: json({ guestPack: { id: 'guestPack' } }),
      packs__m: json({ pending: { guestPack: { t: 1 } } }),
      'vault:u1:packs': json({ ownPack: { id: 'ownPack' } }),
      'vault:u1:packs__m': json({ lastSync: 5, pending: { ownPack: { t: 2 } } }),
      'vault:u1:user': json({ id: 'u1' }),
    });
    expect(restoreVault({ store, owner: 'u1' })).toBe(3);
    const state = snapshot();
    expect(JSON.parse(state.packs ?? '')).toEqual({
      guestPack: { id: 'guestPack' },
      ownPack: { id: 'ownPack' },
    });
    expect(JSON.parse(state.packs__m ?? '')).toEqual({
      lastSync: 5,
      pending: { ownPack: { t: 2 }, guestPack: { t: 1 } },
    });
    expect(state.user).toBe(json({ id: 'u1' }));
    expect(Object.keys(state).some(isVaultKey)).toBe(false);
  });

  it('clears only the active partition', () => {
    const { store, snapshot } = memoryStore({ packs: '{}', 'vault:u1:packs': '{}' });
    clearActivePartition(store);
    expect(snapshot()).toEqual({ 'vault:u1:packs': '{}' });
  });
});

describe('mergeStoredValue', () => {
  it('takes whichever side exists', () => {
    expect(mergeStoredValue({ key: 'packs', base: null, incoming: 'b' })).toBe('b');
    expect(mergeStoredValue({ key: 'packs', base: 'a', incoming: null })).toBe('a');
  });

  it('keeps the base for unparseable values, non-content keys and arrays', () => {
    expect(mergeStoredValue({ key: 'packs', base: 'not json', incoming: '{}' })).toBe('not json');
    expect(mergeStoredValue({ key: 'packs', base: '[1]', incoming: '{}' })).toBe('[1]');
    expect(mergeStoredValue({ key: 'user', base: json({ id: 'u1' }), incoming: json({}) })).toBe(
      json({ id: 'u1' }),
    );
  });

  it('keeps base rows when ids collide', () => {
    const merged = mergeStoredValue({
      key: 'trips',
      base: json({ t1: { name: 'mine' } }),
      incoming: json({ t1: { name: 'guest' }, t2: { name: 'guest' } }),
    });
    expect(JSON.parse(merged ?? '')).toEqual({ t1: { name: 'mine' }, t2: { name: 'guest' } });
  });

  it('tolerates metadata without pending changes', () => {
    const merged = mergeStoredValue({
      key: 'trips__m',
      base: json({ lastSync: 1 }),
      incoming: json({}),
    });
    expect(JSON.parse(merged ?? '')).toEqual({ lastSync: 1, pending: {} });
  });
});

describe('hasLocalContent', () => {
  it('is false for an empty device or settings alone', () => {
    expect(hasLocalContent(memoryStore().store)).toBe(false);
    expect(hasLocalContent(memoryStore({ voiceSettings: json({ on: true }) }).store)).toBe(false);
  });

  it('ignores deleted rows and empty pending maps', () => {
    const { store } = memoryStore({
      packs: json({ p1: { deleted: true } }),
      packs__m: json({ pending: {} }),
      trips: 'garbage',
    });
    expect(hasLocalContent(store)).toBe(false);
  });

  it('is true for a live row or a pending change', () => {
    expect(hasLocalContent(memoryStore({ trips: json({ t1: { id: 't1' } }) }).store)).toBe(true);
    expect(
      hasLocalContent(memoryStore({ packItems__m: json({ pending: { i1: {} } }) }).store),
    ).toBe(true);
  });
});

describe('resolveLocalOwner', () => {
  it('prefers the cached account', () => {
    expect(resolveLocalOwner({ cachedUserId: 'u1', hasContent: true })).toEqual({
      kind: 'account',
      userId: 'u1',
    });
  });

  it('is a guest only when there is guest content', () => {
    expect(resolveLocalOwner({ cachedUserId: null, hasContent: true })).toEqual({
      kind: 'guest',
      hasContent: true,
    });
    expect(resolveLocalOwner({ cachedUserId: '', hasContent: false })).toEqual({ kind: 'empty' });
  });
});

describe('isNewAccount', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');

  it('is new after a sign-up in this session', () => {
    expect(isNewAccount({ createdAt: null, now, justSignedUp: true })).toBe(true);
  });

  it('is new inside the window and not after it', () => {
    const inside = new Date(now - NEW_ACCOUNT_WINDOW_MS).toISOString();
    const outside = new Date(now - NEW_ACCOUNT_WINDOW_MS - 1).toISOString();
    expect(isNewAccount({ createdAt: inside, now, justSignedUp: false })).toBe(true);
    expect(isNewAccount({ createdAt: outside, now, justSignedUp: false })).toBe(false);
  });

  it('is not new without a usable creation date', () => {
    expect(isNewAccount({ createdAt: undefined, now, justSignedUp: false })).toBe(false);
    expect(isNewAccount({ createdAt: 'yesterday-ish', now, justSignedUp: false })).toBe(false);
  });
});

describe('planSignIn', () => {
  it('continues for the same account', () => {
    expect(
      planSignIn({
        owner: { kind: 'account', userId: 'u1' },
        userId: 'u1',
        isNew: false,
        hasDormantData: false,
      }),
    ).toEqual({ action: 'continue' });
  });

  it('asks before replacing another account', () => {
    expect(
      planSignIn({
        owner: { kind: 'account', userId: 'u1' },
        userId: 'u2',
        isNew: true,
        hasDormantData: true,
      }),
    ).toEqual({ action: 'confirmSwitch', previousUserId: 'u1' });
  });

  it('moves guest data into a brand-new account', () => {
    expect(
      planSignIn({
        owner: { kind: 'guest', hasContent: true },
        userId: 'u1',
        isNew: true,
        hasDormantData: false,
      }),
    ).toEqual({ action: 'adoptGuestData' });
  });

  it('asks about guest data for an existing account', () => {
    expect(
      planSignIn({
        owner: { kind: 'guest', hasContent: true },
        userId: 'u1',
        isNew: false,
        hasDormantData: false,
      }),
    ).toEqual({ action: 'askAboutGuestData' });
    expect(
      planSignIn({
        owner: { kind: 'guest', hasContent: true },
        userId: 'u1',
        isNew: true,
        hasDormantData: true,
      }),
    ).toEqual({ action: 'askAboutGuestData' });
  });

  it('continues on an empty device', () => {
    expect(
      planSignIn({ owner: { kind: 'empty' }, userId: 'u1', isNew: false, hasDormantData: false }),
    ).toEqual({ action: 'continue' });
  });

  it('brings back data this account left aside when the device is empty', () => {
    expect(
      planSignIn({ owner: { kind: 'empty' }, userId: 'u1', isNew: false, hasDormantData: true }),
    ).toEqual({ action: 'restoreDormant' });
  });
});

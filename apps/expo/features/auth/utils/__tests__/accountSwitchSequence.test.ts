import { describe, expect, it } from 'vitest';
import {
  hasLocalContent,
  hasVault,
  isVaultKey,
  PARTITION_JOURNAL_KEY,
  planSignIn,
  resolveLocalOwner,
  runPendingPartitionOperation,
  type SyncKeyValueStore,
  writePartitionJournal,
} from '../accountPartitions';

const TESTER = { id: '96cc16fc', email: 'tester@packrat.test' };
const TESTER2 = { id: '370eefc5', email: 'tester2@packrat.test' };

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
  const read = (key: string) => JSON.parse(map.get(key) ?? 'null');
  return { store, map, read };
}

const json = (value: unknown) => JSON.stringify(value);

/**
 * Stand-in for Legend State's SQLite persist plugin: it reads a table once, keeps it in memory, and
 * writes the whole cached table back on every change. That write-back is what mixed partitions
 * when keys were moved under a running app.
 */
function legendCache(store: SyncKeyValueStore) {
  const cache = new Map<string, string | null>();
  return {
    load(table: string) {
      cache.set(table, store.getItemSync(table));
    },
    writeBack(table: string) {
      const value = cache.get(table);
      if (value) store.setItemSync(table, value);
    },
  };
}

/** One launch of the app: the journal is applied before any store reads a table. */
function launch(store: SyncKeyValueStore) {
  runPendingPartitionOperation(store);
  const cache = legendCache(store);
  for (const table of ['packs', 'packs__m', 'packItems', 'packItems__m', 'user']) cache.load(table);
  return cache;
}

function signInPlan(store: SyncKeyValueStore, userId: string) {
  const user = JSON.parse(store.getItemSync('user') ?? 'null') as { id?: string } | null;
  return planSignIn({
    owner: resolveLocalOwner({ cachedUserId: user?.id, hasContent: hasLocalContent(store) }),
    userId,
    isNew: false,
    hasDormantData: hasVault({ store, owner: userId }),
  });
}

describe('switching accounts with an offline change queued (TECNO hand-test sequence)', () => {
  it('keeps each account in its own partition and never loses the queued change', () => {
    // tester is signed in, expired, with Trekking Poles added offline and still pending.
    const { store, map, read } = memoryStore({
      user: json(TESTER),
      authMethod: 'email',
      authSessionExpired: 'true',
      packs: json({ alpine: { id: 'alpine', userId: TESTER.id } }),
      packs__m: json({ lastSync: 1 }),
      packItems: json({
        bear: { id: 'bear', userId: TESTER.id },
        poles: { id: 'poles', userId: TESTER.id },
      }),
      packItems__m: json({ lastSync: 1, pending: { poles: { t: 'create' } } }),
    });
    let cache = launch(store);

    // "Use a different account" → tester2 → confirm switch.
    expect(signInPlan(store, TESTER2.id)).toEqual({
      action: 'confirmSwitch',
      previousUserId: TESTER.id,
    });
    writePartitionJournal({
      store,
      operation: {
        kind: 'switch',
        fromOwner: TESTER.id,
        toUserId: TESTER2.id,
        toUserJson: json(TESTER2),
        method: 'email',
      },
    });
    // Before the reload lands, the old runtime re-persists its cached tables.
    cache.writeBack('packItems');
    cache.writeBack('packItems__m');

    // Relaunch as tester2: nothing of tester's is active, and the queued change is aside.
    cache = launch(store);
    expect(read('user')).toEqual(TESTER2);
    expect(map.has('packItems')).toBe(false);
    expect(map.has('authSessionExpired')).toBe(false);
    expect(read(`vault:${TESTER.id}:packItems__m`)).toEqual({
      lastSync: 1,
      pending: { poles: { t: 'create' } },
    });
    expect(read(`vault:${TESTER.id}:packItems`)).toHaveProperty('poles');

    // tester2 syncs its own data, then signs out; the old runtime writes its cache back again.
    store.setItemSync('packs', json({ desert: { id: 'desert', userId: TESTER2.id } }));
    store.setItemSync('packItems', json({ hoody: { id: 'hoody', userId: TESTER2.id } }));
    cache = legendCache(store);
    cache.load('packs');
    cache.load('packItems');
    writePartitionJournal({ store, operation: { kind: 'clear' } });
    for (const key of [...map.keys()]) if (!isVaultKey(key)) map.delete(key);
    cache.writeBack('packs');
    cache.writeBack('packItems');

    // Relaunch signed out: tester2's rows are gone, tester's data is still aside.
    launch(store);
    expect([...map.keys()].filter((key) => !isVaultKey(key))).toEqual([]);

    // tester signs back in on the now-empty device: their own data comes back.
    expect(signInPlan(store, TESTER.id)).toEqual({ action: 'restoreDormant' });
    writePartitionJournal({
      store,
      operation: {
        kind: 'switch',
        fromOwner: null,
        toUserId: TESTER.id,
        toUserJson: json(TESTER),
        method: 'email',
      },
    });
    launch(store);

    expect(read('user')).toEqual(TESTER);
    expect(Object.keys(read('packs'))).toEqual(['alpine']);
    expect(Object.keys(read('packItems')).sort()).toEqual(['bear', 'poles']);
    expect(read('packItems__m')).toEqual({ lastSync: 1, pending: { poles: { t: 'create' } } });
    // Signed in just now, so sync resumes and the queued change uploads.
    expect(map.has('authSessionExpired')).toBe(false);
    expect(map.get('authMethod')).toBe('email');
    expect([...map.keys()].some(isVaultKey)).toBe(false);
  });
});

describe('runPendingPartitionOperation', () => {
  it('does nothing without a journal', () => {
    const { store, map } = memoryStore({ packs: json({ p: {} }) });
    expect(runPendingPartitionOperation(store)).toBeNull();
    expect(Object.fromEntries(map)).toEqual({ packs: json({ p: {} }) });
  });

  it('ignores and removes a malformed journal', () => {
    const { store, map } = memoryStore({
      [PARTITION_JOURNAL_KEY]: json({ kind: 'switch', toUserId: 5 }),
      packs: '{}',
    });
    expect(runPendingPartitionOperation(store)).toBeNull();
    expect(Object.fromEntries(map)).toEqual({ packs: '{}' });
  });

  it('finishes an interrupted switch without stashing the restored data', () => {
    const { store, map, read } = memoryStore({
      [PARTITION_JOURNAL_KEY]: json({
        kind: 'switch',
        fromOwner: 'u1',
        toUserId: 'u2',
        toUserJson: json({ id: 'u2' }),
        method: 'google',
        stage: 'restore',
      }),
      // u2's restore had started: one key back, one still aside.
      packs: json({ own: { id: 'own' } }),
      'vault:u2:trips': json({ t: { id: 't' } }),
      'vault:u1:packs': json({ old: { id: 'old' } }),
    });
    expect(runPendingPartitionOperation(store)).toBe('switch');
    expect(read('packs')).toEqual({ own: { id: 'own' } });
    expect(read('trips')).toEqual({ t: { id: 't' } });
    expect(read('user')).toEqual({ id: 'u2' });
    expect(map.get('authMethod')).toBe('google');
    expect(read('vault:u1:packs')).toEqual({ old: { id: 'old' } });
    expect(map.has(PARTITION_JOURNAL_KEY)).toBe(false);
  });

  it('brings kept guest data back after a sign-out', () => {
    const { store, map } = memoryStore({
      [PARTITION_JOURNAL_KEY]: json({ kind: 'clear' }),
      user: json({ id: 'u1' }),
      packs: json({ mine: {} }),
      'vault:guest:packs': json({ guest: {} }),
      'vault:u2:packs': json({ other: {} }),
    });
    expect(runPendingPartitionOperation(store)).toBe('clear');
    expect(Object.fromEntries(map)).toEqual({
      packs: json({ guest: {} }),
      'vault:u2:packs': json({ other: {} }),
    });
  });

  it('finishes an interrupted sign-out without clearing the guest data it restored', () => {
    // The previous launch cleared the account's data, recorded the restore stage, and moved
    // `packs` back from the guest vault before stopping; `trips` was still in the vault.
    const { store, map } = memoryStore({
      [PARTITION_JOURNAL_KEY]: json({ kind: 'clear', stage: 'restore' }),
      packs: json({ guest: {} }),
      'vault:guest:trips': json({ guestTrip: {} }),
    });
    expect(runPendingPartitionOperation(store)).toBe('clear');
    expect(Object.fromEntries(map)).toEqual({
      packs: json({ guest: {} }),
      trips: json({ guestTrip: {} }),
    });
  });

  it('records the restore stage before bringing guest data back', () => {
    const stages: unknown[] = [];
    const { store } = memoryStore({
      [PARTITION_JOURNAL_KEY]: json({ kind: 'clear' }),
      packs: json({ mine: {} }),
      'vault:guest:packs': json({ guest: {} }),
    });
    const setItemSync = store.setItemSync;
    store.setItemSync = (key, value) => {
      if (key === PARTITION_JOURNAL_KEY) stages.push(JSON.parse(value).stage);
      setItemSync(key, value);
    };
    runPendingPartitionOperation(store);
    expect(stages).toEqual(['restore']);
  });

  it('repairs a device where the signed-in account also has data aside', () => {
    const { store, map, read } = memoryStore({
      user: json({ id: 'u1' }),
      packItems: json({ synced: { id: 'synced' } }),
      'vault:u1:packItems': json({ queued: { id: 'queued' } }),
      'vault:u1:packItems__m': json({ pending: { queued: {} } }),
    });
    expect(runPendingPartitionOperation(store)).toBeNull();
    expect(read('packItems')).toEqual({ queued: { id: 'queued' }, synced: { id: 'synced' } });
    expect(read('packItems__m')).toEqual({ pending: { queued: {} } });
    expect([...map.keys()].some(isVaultKey)).toBe(false);
  });

  it('ignores a signed-in record without an id', () => {
    const { store, map } = memoryStore({ user: json({ email: 'x' }), 'vault:x:packs': '{}' });
    expect(runPendingPartitionOperation(store)).toBeNull();
    expect(map.has('vault:x:packs')).toBe(true);
  });
});

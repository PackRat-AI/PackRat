import { isObject, isString } from '@packrat/guards';
import { safeJsonParse, safeJsonStringify } from '@packrat/utils';
/**
 * Local data ownership. Everything the app persists lives in one key-value store under global
 * keys (`packs`, `trips`, …), which is the *active* partition: it belongs to whoever is signed in,
 * or to the guest. When another account signs in, the active partition is moved aside under
 * `vault:<owner>:<key>` and left dormant — never synced — until its owner signs back in and it is
 * moved back. Same model as Realm/Replicache opening a per-user database; the app reloads after a
 * switch so every in-memory store re-reads the partition now in place.
 */

/** The synchronous subset of `expo-sqlite/kv-store` the partition moves need. */
export interface SyncKeyValueStore {
  getAllKeysSync(): string[];
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): unknown;
}

export const GUEST_OWNER = 'guest';
const VAULT_PREFIX = 'vault:';
/** Legend State keeps a table's pending changes and sync cursor under `<table>__m`. */
const METADATA_SUFFIX = '__m';

/** Tables holding things the user made. Settings and caches alone don't make a guest "have data". */
const CONTENT_TABLES: readonly string[] = Object.freeze([
  'packs',
  'packItems',
  'packTemplates',
  'packTemplateItems',
  'trips',
  'tripStatsEntries',
  'tripGoals',
  'trailReportOutbox',
]);

export function vaultKey({ owner, key }: { owner: string; key: string }): string {
  return `${VAULT_PREFIX}${owner}:${key}`;
}

export function isVaultKey(key: string): boolean {
  return key.startsWith(VAULT_PREFIX);
}

function vaultPrefix(owner: string): string {
  return `${VAULT_PREFIX}${owner}:`;
}

function activeKeys(store: SyncKeyValueStore): string[] {
  return store.getAllKeysSync().filter((key) => !isVaultKey(key));
}

function ownerVaultKeys({ store, owner }: { store: SyncKeyValueStore; owner: string }): string[] {
  const prefix = vaultPrefix(owner);
  return store.getAllKeysSync().filter((key) => key.startsWith(prefix));
}

export function hasVault({ store, owner }: { store: SyncKeyValueStore; owner: string }): boolean {
  return ownerVaultKeys({ store, owner }).length > 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isObject(value)
    ? (value as Record<string, unknown>) // safe-cast: narrowed to a plain object
    : null;
}

function parseRecord(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    return asRecord(safeJsonParse(raw, { strict: true }));
  } catch {
    return null;
  }
}

function isLiveRow(row: unknown): boolean {
  return !asRecord(row)?.deleted;
}

/** Whether the active partition holds anything the user made (a live row or a pending change). */
export function hasLocalContent(store: SyncKeyValueStore): boolean {
  return CONTENT_TABLES.some((table) => {
    const rows = parseRecord(store.getItemSync(table));
    if (rows && Object.values(rows).some(isLiveRow)) return true;
    const pending = asRecord(parseRecord(store.getItemSync(`${table}${METADATA_SUFFIX}`))?.pending);
    return pending !== null && Object.keys(pending).length > 0;
  });
}

/**
 * Combines one stored key from a restored partition (`base`) with the same key from the
 * partition being folded into it (`incoming`). Tables are keyed by row id, so rows union; pending
 * changes union; everything else (sync cursors, the account record, settings) keeps `base`.
 */
export function mergeStoredValue({
  key,
  base,
  incoming,
}: {
  key: string;
  base: string | null;
  incoming: string | null;
}): string | null {
  if (base === null) return incoming;
  if (incoming === null) return base;
  const baseRecord = parseRecord(base);
  const incomingRecord = parseRecord(incoming);
  if (!baseRecord || !incomingRecord) return base;
  if (key.endsWith(METADATA_SUFFIX)) {
    const basePending = asRecord(baseRecord.pending) ?? {};
    const incomingPending = asRecord(incomingRecord.pending) ?? {};
    return safeJsonStringify({ ...baseRecord, pending: { ...basePending, ...incomingPending } });
  }
  if (!CONTENT_TABLES.includes(key)) return base;
  return safeJsonStringify({ ...incomingRecord, ...baseRecord });
}

/**
 * Moves every active key into `owner`'s vault. Anything already dormant for that owner is merged
 * with, never replaced: a replace is how one account's queued changes get silently dropped.
 * Re-running after an interruption finishes the move without losing what already moved.
 */
export function stashActivePartition({
  store,
  owner,
}: {
  store: SyncKeyValueStore;
  owner: string;
}): number {
  const keys = activeKeys(store);
  for (const key of keys) {
    const target = vaultKey({ owner, key });
    const value = mergeStoredValue({
      key,
      base: store.getItemSync(key),
      incoming: store.getItemSync(target),
    });
    if (value !== null) store.setItemSync(target, value);
    store.removeItemSync(key);
  }
  return keys.length;
}

/**
 * Moves `owner`'s vault back into place. Keys already active are folded in rather than overwritten
 * (guest data joining an account, or a partial earlier restore), so nothing queued is lost.
 */
export function restoreVault({
  store,
  owner,
}: {
  store: SyncKeyValueStore;
  owner: string;
}): number {
  const prefix = vaultPrefix(owner);
  const keys = ownerVaultKeys({ store, owner });
  for (const stashedKey of keys) {
    const key = stashedKey.slice(prefix.length);
    const value = mergeStoredValue({
      key,
      base: store.getItemSync(stashedKey),
      incoming: store.getItemSync(key),
    });
    if (value !== null) store.setItemSync(key, value);
    store.removeItemSync(stashedKey);
  }
  return keys.length;
}

/** Drops the active partition only; other accounts' dormant data stays. */
export function clearActivePartition(store: SyncKeyValueStore): void {
  for (const key of activeKeys(store)) store.removeItemSync(key);
}

/** Who the data on this device belongs to right now. */
export type LocalOwner =
  | { kind: 'account'; userId: string }
  | { kind: 'guest'; hasContent: boolean }
  | { kind: 'empty' };

export function resolveLocalOwner({
  cachedUserId,
  hasContent,
}: {
  cachedUserId: string | null | undefined;
  hasContent: boolean;
}): LocalOwner {
  if (cachedUserId) return { kind: 'account', userId: cachedUserId };
  return hasContent ? { kind: 'guest', hasContent: true } : { kind: 'empty' };
}

/** An account created this recently counts as brand new, so guest data moves in without asking. */
export const NEW_ACCOUNT_WINDOW_MS = 60 * 60 * 1000;

export function isNewAccount({
  createdAt,
  now,
  justSignedUp,
}: {
  createdAt: string | null | undefined;
  now: number;
  justSignedUp: boolean;
}): boolean {
  if (justSignedUp) return true;
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && now - created <= NEW_ACCOUNT_WINDOW_MS;
}

/**
 * What a successful sign-in does with the data already on the device.
 * - `continue`: same account, or nothing local — apply the sign-in, pending changes sync.
 * - `restoreDormant`: nothing local, and this account left data aside here — bring it back.
 * - `adoptGuestData`: guest data into a brand-new account — it uploads.
 * - `confirmSwitch`: another account's data is here — warn, then put it aside.
 * - `askAboutGuestData`: guest data and an existing account — add it, or keep it separate.
 */
export type SignInPlan =
  | { action: 'continue' }
  | { action: 'restoreDormant' }
  | { action: 'adoptGuestData' }
  | { action: 'confirmSwitch'; previousUserId: string }
  | { action: 'askAboutGuestData' };

export function planSignIn({
  owner,
  userId,
  isNew,
  hasDormantData,
}: {
  owner: LocalOwner;
  userId: string;
  isNew: boolean;
  /** This account has data put aside on the device. */
  hasDormantData: boolean;
}): SignInPlan {
  if (owner.kind === 'account') {
    return owner.userId === userId
      ? { action: 'continue' }
      : { action: 'confirmSwitch', previousUserId: owner.userId };
  }
  if (owner.kind === 'guest') {
    return isNew && !hasDormantData
      ? { action: 'adoptGuestData' }
      : { action: 'askAboutGuestData' };
  }
  return hasDormantData ? { action: 'restoreDormant' } : { action: 'continue' };
}

/**
 * A partition change is never made by the running app. Legend State keeps every table it has read
 * in memory and writes the whole table back on the next change, so keys moved under a live app
 * reappear — the previous owner's rows mixed into the new partition, or their queued changes
 * uploaded into the wrong account. Instead the app records the change here and reloads; the next
 * launch applies it before any store loads, when nothing in memory can write back.
 *
 * Kept under the vault prefix so it is never mistaken for, moved with, or cleared with active data.
 */
export const PARTITION_JOURNAL_KEY = 'vault:__journal';

/** Keys that describe the active account's sign-in rather than its data. */
const AUTH_METHOD_KEY = 'authMethod';
const SESSION_EXPIRED_KEY = 'authSessionExpired';
const USER_KEY = 'user';

export type PartitionOperation =
  | {
      kind: 'switch';
      /** Owner of the data on the device now, put aside first. Null folds it into the target. */
      fromOwner: string | null;
      /** The account signing in: its id and the JSON Legend State persists under `user`. */
      toUserId: string;
      toUserJson: string;
      method: string;
      /** Progress, so a launch interrupted mid-switch never stashes the restored data. */
      stage?: 'stash' | 'restore';
    }
  /** Sign-out or account deletion: drop the active partition, bring kept guest data back. */
  | {
      kind: 'clear';
      /** Progress, so a launch interrupted mid-restore never clears the guest data it brought back. */
      stage?: 'clear' | 'restore';
    };

export function writePartitionJournal({
  store,
  operation,
}: {
  store: SyncKeyValueStore;
  operation: PartitionOperation;
}): void {
  store.setItemSync(PARTITION_JOURNAL_KEY, safeJsonStringify(operation));
}

function readPartitionJournal(store: SyncKeyValueStore): PartitionOperation | null {
  const record = parseRecord(store.getItemSync(PARTITION_JOURNAL_KEY));
  if (record?.kind === 'clear') {
    return { kind: 'clear', stage: record.stage === 'restore' ? 'restore' : 'clear' };
  }
  if (
    record?.kind === 'switch' &&
    isString(record.toUserId) &&
    isString(record.toUserJson) &&
    isString(record.method) &&
    (record.fromOwner === null || isString(record.fromOwner))
  ) {
    return {
      kind: 'switch',
      fromOwner: record.fromOwner,
      toUserId: record.toUserId,
      toUserJson: record.toUserJson,
      method: record.method,
      stage: record.stage === 'restore' ? 'restore' : 'stash',
    };
  }
  return null;
}

function applySwitch({
  store,
  operation,
}: {
  store: SyncKeyValueStore;
  operation: Extract<PartitionOperation, { kind: 'switch' }>;
}): void {
  if (operation.stage !== 'restore' && operation.fromOwner !== null) {
    stashActivePartition({ store, owner: operation.fromOwner });
  }
  writePartitionJournal({ store, operation: { ...operation, stage: 'restore' } });
  restoreVault({ store, owner: operation.toUserId });
  store.setItemSync(USER_KEY, operation.toUserJson);
  store.setItemSync(AUTH_METHOD_KEY, operation.method);
  // The account just signed in; a lapse recorded with its dormant data no longer holds.
  store.removeItemSync(SESSION_EXPIRED_KEY);
}

function activeUserId(store: SyncKeyValueStore): string | null {
  const id = parseRecord(store.getItemSync(USER_KEY))?.id;
  return isString(id) && id ? id : null;
}

/**
 * Runs at launch, before any store loads: applies a recorded partition change, then makes sure the
 * signed-in account has no dormant copy of its own data left aside. Returns what it applied.
 */
export function runPendingPartitionOperation(
  store: SyncKeyValueStore,
): PartitionOperation['kind'] | null {
  const operation = readPartitionJournal(store);
  if (operation?.kind === 'switch') applySwitch({ store, operation });
  if (operation?.kind === 'clear') {
    if (operation.stage !== 'restore') {
      clearActivePartition(store);
      writePartitionJournal({ store, operation: { kind: 'clear', stage: 'restore' } });
    }
    restoreVault({ store, owner: GUEST_OWNER });
  }
  store.removeItemSync(PARTITION_JOURNAL_KEY);

  const userId = activeUserId(store);
  if (userId && hasVault({ store, owner: userId })) restoreVault({ store, owner: userId });
  return operation?.kind ?? null;
}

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
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>) // safe-cast: narrowed to a non-null, non-array object
    : null;
}

function parseRecord(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return null;
  }
}

function isLiveRow(row: unknown): boolean {
  return !(row !== null && typeof row === 'object' && (row as { deleted?: unknown }).deleted);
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
    return JSON.stringify({ ...baseRecord, pending: { ...basePending, ...incomingPending } });
  }
  if (!CONTENT_TABLES.includes(key)) return base;
  return JSON.stringify({ ...incomingRecord, ...baseRecord });
}

/** Moves every active key into `owner`'s vault, replacing anything already dormant there. */
export function stashActivePartition({
  store,
  owner,
}: {
  store: SyncKeyValueStore;
  owner: string;
}): number {
  for (const key of ownerVaultKeys({ store, owner })) store.removeItemSync(key);
  const keys = activeKeys(store);
  for (const key of keys) {
    const value = store.getItemSync(key);
    if (value !== null) store.setItemSync(vaultKey({ owner, key }), value);
    store.removeItemSync(key);
  }
  return keys.length;
}

/**
 * Moves `owner`'s vault back into place. With `merge`, keys already active are folded into the
 * restored ones (guest data joining an account); without it the active partition must be empty.
 */
export function restoreVault({
  store,
  owner,
  merge = false,
}: {
  store: SyncKeyValueStore;
  owner: string;
  merge?: boolean;
}): number {
  const prefix = vaultPrefix(owner);
  const keys = ownerVaultKeys({ store, owner });
  for (const stashedKey of keys) {
    const key = stashedKey.slice(prefix.length);
    const stashed = store.getItemSync(stashedKey);
    const value = merge
      ? mergeStoredValue({ key, base: stashed, incoming: store.getItemSync(key) })
      : stashed;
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
 * - `adoptGuestData`: guest data into a brand-new account — it uploads.
 * - `confirmSwitch`: another account's data is here — warn, then put it aside.
 * - `askAboutGuestData`: guest data and an existing account — add it, or keep it separate.
 */
export type SignInPlan =
  | { action: 'continue' }
  | { action: 'adoptGuestData' }
  | { action: 'confirmSwitch'; previousUserId: string }
  | { action: 'askAboutGuestData' };

export function planSignIn({
  owner,
  userId,
  isNew,
}: {
  owner: LocalOwner;
  userId: string;
  isNew: boolean;
}): SignInPlan {
  if (owner.kind === 'account') {
    return owner.userId === userId
      ? { action: 'continue' }
      : { action: 'confirmSwitch', previousUserId: owner.userId };
  }
  if (owner.kind === 'guest') {
    return isNew ? { action: 'adoptGuestData' } : { action: 'askAboutGuestData' };
  }
  return { action: 'continue' };
}

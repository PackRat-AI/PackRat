import { type Observable, syncState, when } from '@legendapp/state';
import { isString, toRecord } from '@packrat/guards';

export type SyncedRow = {
  id: string;
  createdAt?: string | Date | null;
  deleted?: boolean;
};

function wasAcknowledged(row: SyncedRow): boolean {
  return row.createdAt != null && row.createdAt !== '';
}

function stampTime(value: unknown): number | undefined {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? undefined : time;
  }
  if (!isString(value) || value === '') return undefined;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? undefined : time;
}

/** Later of the client stamp and the server stamp. Either can be missing. */
function bornAt(row: SyncedRow): number | undefined {
  const local = stampTime(toRecord(row).localCreatedAt);
  const created = stampTime(row.createdAt);
  if (local === undefined) return created;
  if (created === undefined) return local;
  return Math.max(local, created);
}

/**
 * When the create response was applied, on the client clock. That is later
 * than the server `createdAt`, which is assigned before the commit is visible
 * to the list query that was already in flight.
 */
function acknowledgedAt(row: SyncedRow): number | undefined {
  const acked = stampTime(toRecord(row).localAcknowledgedAt);
  if (acked !== undefined) return acked;
  return bornAt(row);
}

/**
 * `listedAt` is captured before the request. A row acknowledged at or after
 * that instant was committed while this request was already in flight, so a
 * payload that omits it did not see a delete.
 */
function bornDuringList({
  row,
  listedAt,
}: {
  row: SyncedRow;
  listedAt: number | undefined;
}): boolean {
  if (listedAt === undefined) return false;
  const born = acknowledgedAt(row);
  return born !== undefined && born >= listedAt;
}

/** Stamp a create response so a list that started earlier does not drop the row. */
export function withLocalAck<T extends object>(row: T): T & { localAcknowledgedAt: string } {
  return { ...row, localAcknowledgedAt: new Date().toISOString() };
}

function isLocalRow<Local extends SyncedRow>(value: unknown): value is Local {
  return isString(toRecord(value).id);
}

/** peek() on a generic Observable collapses to unknown (legend-state index.d.ts). */
function cacheRows<Local extends SyncedRow>(value: unknown): Record<string, Local> | undefined {
  const record: Record<string, Local> = {};
  for (const [key, row] of Object.entries(toRecord(value))) {
    if (!isLocalRow<Local>(row)) continue;
    record[key] = row;
  }
  return record;
}

/**
 * A full list synced with `mode: 'merge'` writes the rows it received and
 * leaves every other key in place. After a reload, a row the server already
 * deleted comes back from the local cache and stays on screen.
 *
 * Rows the server omitted, and has already acknowledged (`createdAt`), come
 * back with `deleted: true` so Legend State removes them. A pending create
 * has no `createdAt` yet and stays. Pass `listedAt` from before the request
 * so a create whose response landed during that request is not treated as a delete.
 */
export function tombstoneOmittedRows<Local extends SyncedRow, Remote extends SyncedRow>({
  local,
  remote,
  listedAt,
}: {
  local: Record<string, Local> | null | undefined;
  remote: readonly Remote[];
  listedAt?: number;
}): Array<Remote | (Local & { deleted: true })> {
  const remoteIds = new Set<string>();
  for (const row of remote) {
    if (row?.id) remoteIds.add(row.id);
  }
  const tombstones: Array<Local & { deleted: true }> = [];
  if (local) {
    for (const row of Object.values(local)) {
      if (!row?.id || remoteIds.has(row.id) || !wasAcknowledged(row)) continue;
      if (bornDuringList({ row, listedAt })) continue;
      tombstones.push({ ...row, deleted: true });
    }
  }
  if (tombstones.length === 0) return [...remote];
  return [...remote, ...tombstones];
}

/**
 * Persist can land after the list request starts. Wait until it has loaded
 * before reading the cache, or the tombstones miss the rows that cache is
 * about to merge back in.
 */
export async function reconcileFullList<Local extends SyncedRow, Remote extends SyncedRow>({
  store,
  remote,
  listedAt,
}: {
  store: Observable<Record<string, Local>>;
  remote: readonly Remote[];
  listedAt?: number;
}): Promise<Array<Remote | (Local & { deleted: true })>> {
  await when(syncState(store).isPersistLoaded);
  return tombstoneOmittedRows({ local: cacheRows<Local>(store.peek()), remote, listedAt });
}

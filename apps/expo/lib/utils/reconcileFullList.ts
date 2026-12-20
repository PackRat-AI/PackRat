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
 * has no `createdAt` yet and stays.
 */
export function tombstoneOmittedRows<Local extends SyncedRow, Remote extends SyncedRow>({
  local,
  remote,
}: {
  local: Record<string, Local> | null | undefined;
  remote: readonly Remote[];
}): Array<Remote | (Local & { deleted: true })> {
  const remoteIds = new Set<string>();
  for (const row of remote) {
    if (row?.id) remoteIds.add(row.id);
  }
  const tombstones: Array<Local & { deleted: true }> = [];
  if (local) {
    for (const row of Object.values(local)) {
      if (!row?.id || remoteIds.has(row.id) || !wasAcknowledged(row)) continue;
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
}: {
  store: Observable<Record<string, Local>>;
  remote: readonly Remote[];
}): Promise<Array<Remote | (Local & { deleted: true })>> {
  await when(syncState(store).isPersistLoaded);
  return tombstoneOmittedRows({ local: cacheRows<Local>(store.peek()), remote });
}

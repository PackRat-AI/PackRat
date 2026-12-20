import { observable, syncState, when } from '@legendapp/state';
import { type ObservablePersistPlugin, syncObservable } from '@legendapp/state/sync';
import { syncedCrud } from '@legendapp/state/sync-plugins/crud';
import { describe, expect, it } from 'vitest';
import { reconcileFullList, type SyncedRow, tombstoneOmittedRows } from '../reconcileFullList';

type Row = SyncedRow & { name: string };

const deletedOnServer: Row = {
  id: 'trip-deleted',
  name: 'E2E-DeleteTrip-1797783664133',
  createdAt: '2026-12-01T00:00:00.000Z',
  deleted: false,
};

const pendingCreate: Row = {
  id: 'trip-pending',
  name: 'Not on the server yet',
  deleted: false,
};

/** In-memory stand-in for the sqlite cache. Legend calls this interface itself. */
class MemoryPersist implements ObservablePersistPlugin {
  constructor(
    private readonly saved: Record<string, Row>,
    private readonly delayMs: number,
  ) {}

  async loadTable() {
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
  }

  getTable<T>(_table: string, _init: object): T {
    // ObservablePersistPlugin.getTable is generic over the caller's table type.
    return this.saved as T;
  }

  getMetadata() {
    return {};
  }

  set() {}

  setMetadata() {}

  deleteTable() {}

  deleteMetadata() {}
}

async function reloadFromCache(remote: readonly Row[], delayMs: number) {
  const store = observable<Record<string, Row>>({});
  syncObservable(
    store,
    syncedCrud({
      fieldCreatedAt: 'createdAt',
      fieldUpdatedAt: 'updatedAt',
      fieldDeleted: 'deleted',
      mode: 'merge',
      changesSince: 'last-sync',
      persist: {
        plugin: new MemoryPersist(
          {
            [deletedOnServer.id]: deletedOnServer,
            [pendingCreate.id]: pendingCreate,
          },
          delayMs,
        ),
        name: `reconcile-${delayMs}-${remote.length}`,
      },
      list: () => reconcileFullList({ store, remote }),
    }),
  );
  await when(syncState(store).isLoaded);
  await new Promise((resolve) => setTimeout(resolve, delayMs + 30));
  return store.peek();
}

describe('reconcileFullList', () => {
  it('drops a synced trip the server no longer returns and keeps a pending create', async () => {
    for (const delayMs of [0, 40]) {
      const rows = await reloadFromCache([], delayMs);
      expect(rows[deletedOnServer.id], `delay ${delayMs}`).toBeUndefined();
      expect(rows[pendingCreate.id]?.name).toBe(pendingCreate.name);
    }
  });

  it('keeps a synced trip the server still returns', async () => {
    const rows = await reloadFromCache([deletedOnServer], 0);
    expect(rows[deletedOnServer.id]?.name).toBe(deletedOnServer.name);
    expect(rows[pendingCreate.id]?.name).toBe(pendingCreate.name);
  });

  it('keeps a trip the server acknowledged while this list request was already in flight', () => {
    const createdDuringList = {
      id: 'trip-new',
      name: 'E2E-Trip-new',
      createdAt: '2026-12-20T20:55:40.000Z',
      localCreatedAt: '2026-12-20T20:55:39.000Z',
      deleted: false,
    };
    const listedAt = new Date('2026-12-20T20:55:30.000Z').getTime();
    expect(
      tombstoneOmittedRows({
        local: { [createdDuringList.id]: createdDuringList },
        remote: [],
        listedAt,
      }),
    ).toEqual([]);
  });

  it('keeps a row when the client stamp is during the list and the server clock is behind', () => {
    const skewed = {
      id: 'trip-skew',
      name: 'Skew',
      createdAt: '2026-12-20T20:55:20.000Z',
      localCreatedAt: '2026-12-20T20:55:39.000Z',
      deleted: false,
    };
    const listedAt = new Date('2026-12-20T20:55:30.000Z').getTime();
    expect(
      tombstoneOmittedRows({
        local: { [skewed.id]: skewed },
        remote: [],
        listedAt,
      }),
    ).toEqual([]);
  });

  it('keeps a trip when this list started before the create response landed', () => {
    const created = {
      id: 'trip-ack',
      name: 'Ack',
      createdAt: '2026-12-20T20:55:20.000Z',
      localCreatedAt: '2026-12-20T20:55:19.000Z',
      localAcknowledgedAt: '2026-12-20T20:55:40.000Z',
      deleted: false,
    };
    const listedAt = new Date('2026-12-20T20:55:30.000Z').getTime();
    expect(
      tombstoneOmittedRows({
        local: { [created.id]: created },
        remote: [],
        listedAt,
      }),
    ).toEqual([]);
  });

  it('tombstones a trip once a list starts after the create response', () => {
    const created = {
      id: 'trip-acked-earlier',
      name: 'Earlier',
      createdAt: '2026-12-20T20:55:20.000Z',
      localCreatedAt: '2026-12-20T20:55:19.000Z',
      localAcknowledgedAt: '2026-12-20T20:55:25.000Z',
      deleted: false,
    };
    const listedAt = new Date('2026-12-20T20:55:30.000Z').getTime();
    expect(
      tombstoneOmittedRows({
        local: { [created.id]: created },
        remote: [],
        listedAt,
      }),
    ).toEqual([{ ...created, deleted: true }]);
  });

  it('still tombstones an acknowledged row whose stamps are before this list', () => {
    const listedAt = new Date('2026-12-20T20:55:30.000Z').getTime();
    const dated: Row = {
      id: 'trip-dated',
      name: 'Dated',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      deleted: false,
    };
    expect(
      tombstoneOmittedRows({
        local: { [deletedOnServer.id]: deletedOnServer, [dated.id]: dated },
        remote: [],
        listedAt,
      }),
    ).toEqual([
      { ...deletedOnServer, deleted: true },
      { ...dated, deleted: true },
    ]);
  });

  it('tombstones only rows the server has acknowledged and then omitted', () => {
    const dated: Row = {
      id: 'trip-dated',
      name: 'Dated',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      deleted: false,
    };
    const blankStamp: Row = { id: 'trip-blank', name: 'Blank', createdAt: '', deleted: false };
    const noId: Row = { id: '', name: 'No id', deleted: false };

    expect(tombstoneOmittedRows({ local: undefined, remote: [dated] })).toEqual([dated]);
    expect(
      tombstoneOmittedRows({
        local: {
          [dated.id]: dated,
          [blankStamp.id]: blankStamp,
          [pendingCreate.id]: pendingCreate,
          '': noId,
        },
        remote: [noId],
      }),
    ).toEqual([noId, { ...dated, deleted: true }]);
  });
});

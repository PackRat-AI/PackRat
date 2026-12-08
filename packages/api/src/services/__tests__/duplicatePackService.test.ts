import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  // Each select (outside or inside the transaction) shifts its rows from here, in call order.
  const selectRows: unknown[][] = [];
  const insertedRows: unknown[][] = [];
  const forLock = vi.fn();
  const packValues = vi.fn();
  const execute = vi.fn();
  const select = () => ({
    from: () => ({
      where: () => ({
        limit: () => {
          const rows = selectRows.shift() ?? [];
          const result = Promise.resolve(rows);
          return Object.assign(result, {
            for: (strength: string) => {
              forLock(strength);
              return Promise.resolve(rows);
            },
          });
        },
      }),
    }),
  });
  const tx = {
    select,
    insert: vi.fn(() => ({
      values: (v: unknown) => {
        packValues(v);
        return {
          onConflictDoNothing: () => ({
            returning: () => Promise.resolve(insertedRows.shift() ?? []),
          }),
        };
      },
    })),
    execute,
  };
  const transaction = vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
  const db = { tag: () => db, select, transaction };
  return { selectRows, insertedRows, forLock, packValues, execute, transaction, db };
});

vi.mock('@packrat/api/db', () => ({ createDb: () => mocks.db }));

import { duplicateName, duplicatePack } from '../duplicatePackService';

const args = { sourcePackId: 'src-1', newPackId: 'new-1', userId: 'me' };
const source = { name: 'JMT', description: 'Sierra', category: 'hiking', tags: ['sierra'] };

beforeEach(() => {
  mocks.selectRows.length = 0;
  mocks.insertedRows.length = 0;
  vi.clearAllMocks();
});

describe('duplicateName', () => {
  it('marks the copy so it is easy to tell apart', () => {
    expect(duplicateName('JMT Thru-hike')).toBe('JMT Thru-hike (copy)');
  });
});

describe('duplicatePack', () => {
  it('creates a private pack owned by the caller and copies items in one statement', async () => {
    mocks.selectRows.push([], [source]);
    mocks.insertedRows.push([{ id: 'new-1' }]);

    await expect(duplicatePack(args)).resolves.toEqual({
      ok: true,
      packId: 'new-1',
      created: true,
    });
    expect(mocks.forLock).toHaveBeenCalledWith('share');
    expect(mocks.packValues).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'new-1',
        userId: 'me',
        name: 'JMT (copy)',
        description: 'Sierra',
        category: 'hiking',
        tags: ['sierra'],
        isPublic: false,
        deleted: false,
      }),
    );
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('returns the earlier copy unchanged when the same request is replayed', async () => {
    mocks.selectRows.push([{ id: 'new-1', userId: 'me' }]);

    await expect(duplicatePack(args)).resolves.toEqual({
      ok: true,
      packId: 'new-1',
      created: false,
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(0);
  });

  it("refuses an id that belongs to someone else's pack", async () => {
    mocks.selectRows.push([{ id: 'new-1', userId: 'other' }]);

    await expect(duplicatePack(args)).resolves.toEqual({ ok: false, reason: 'id_taken' });
    expect(mocks.transaction).toHaveBeenCalledTimes(0);
  });

  it('reads a private, deleted or missing source pack as not found', async () => {
    mocks.selectRows.push([], []);

    await expect(duplicatePack(args)).resolves.toEqual({ ok: false, reason: 'not_found' });
    expect(mocks.packValues).toHaveBeenCalledTimes(0);
  });

  it('returns the winning copy when an overlapping request inserted it first', async () => {
    mocks.selectRows.push([], [source], [{ userId: 'me' }]);
    mocks.insertedRows.push([]);

    await expect(duplicatePack(args)).resolves.toEqual({
      ok: true,
      packId: 'new-1',
      created: false,
    });
    expect(mocks.execute).toHaveBeenCalledTimes(0);
  });

  it('reports the id as taken when an overlapping insert came from someone else', async () => {
    mocks.selectRows.push([], [source], [{ userId: 'other' }]);
    mocks.insertedRows.push([]);

    await expect(duplicatePack(args)).resolves.toEqual({ ok: false, reason: 'id_taken' });
    expect(mocks.execute).toHaveBeenCalledTimes(0);
  });
});

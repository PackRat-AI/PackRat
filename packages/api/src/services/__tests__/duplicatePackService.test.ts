import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  // Each select (outside or inside the transaction) shifts its rows from here, in call order.
  const selectRows: unknown[][] = [];
  const insertedRows: unknown[][] = [];
  const forLock = vi.fn();
  const packValues = vi.fn();
  const execute = vi.fn(async () => ({ rows: copiedPhotos.splice(0) }));
  const copiedPhotos: unknown[] = [];
  const objects = new Map<string, { body: string; httpMetadata: { contentType: string } }>();
  const bucket = {
    get: vi.fn(async (key: string) => objects.get(key) ?? null),
    put: vi.fn(async () => undefined),
  };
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
  return {
    selectRows,
    insertedRows,
    forLock,
    packValues,
    execute,
    transaction,
    db,
    copiedPhotos,
    objects,
    bucket,
  };
});

vi.mock('@packrat/api/db', () => ({ createDb: () => mocks.db }));
vi.mock('@packrat/api/utils/env-validation', () => ({
  getEnv: () => ({ PACKRAT_BUCKET: mocks.bucket }),
}));

import { duplicateName, duplicatePack, photoObjectKey } from '../duplicatePackService';

const args = { sourcePackId: 'src-1', newPackId: 'new-1', userId: 'me' };
const source = { name: 'JMT', description: 'Sierra', category: 'hiking', tags: ['sierra'] };

beforeEach(() => {
  mocks.selectRows.length = 0;
  mocks.insertedRows.length = 0;
  mocks.copiedPhotos.length = 0;
  mocks.objects.clear();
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
    mocks.selectRows.push([], [], []);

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

  it('returns an overlapping copy instead of not found when the source went private meanwhile', async () => {
    mocks.selectRows.push([], [], [{ userId: 'me' }]);

    await expect(duplicatePack(args)).resolves.toEqual({
      ok: true,
      packId: 'new-1',
      created: false,
    });
    expect(mocks.packValues).toHaveBeenCalledTimes(0);
  });

  it('copies each uploaded photo to a file the copier owns', async () => {
    mocks.selectRows.push([], [source]);
    mocks.insertedRows.push([{ id: 'new-1' }]);
    mocks.objects.set('owner-a.jpg', { body: 'A', httpMetadata: { contentType: 'image/jpeg' } });
    mocks.copiedPhotos.push(
      { source_owner: 'owner', source_image: 'a.jpg', new_image: 'u1-a.jpg' },
      { source_owner: 'owner', source_image: 'gone.jpg', new_image: 'u2-gone.jpg' },
    );

    await expect(duplicatePack(args)).resolves.toMatchObject({ ok: true, created: true });
    expect(mocks.bucket.put).toHaveBeenCalledTimes(1);
    expect(mocks.bucket.put).toHaveBeenCalledWith('me-u1-a.jpg', 'A', {
      httpMetadata: { contentType: 'image/jpeg' },
    });
  });

  it('fails the whole copy when a photo cannot be stored, so a retry starts clean', async () => {
    mocks.selectRows.push([], [source]);
    mocks.insertedRows.push([{ id: 'new-1' }]);
    mocks.objects.set('owner-a.jpg', { body: 'A', httpMetadata: { contentType: 'image/jpeg' } });
    mocks.copiedPhotos.push({
      source_owner: 'owner',
      source_image: 'a.jpg',
      new_image: 'u1-a.jpg',
    });
    mocks.bucket.put.mockRejectedValueOnce(new Error('r2 down'));

    await expect(duplicatePack(args)).rejects.toThrow('r2 down');
  });
});

describe('photo helpers', () => {
  it('prefixes the owner once', () => {
    expect(photoObjectKey({ ownerId: 'u', image: 'a.jpg' })).toBe('u-a.jpg');
    expect(photoObjectKey({ ownerId: 'u', image: 'u-a.jpg' })).toBe('u-a.jpg');
  });
});

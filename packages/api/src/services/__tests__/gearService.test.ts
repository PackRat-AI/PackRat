import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeChainDb } from './fakeChainDb';

const fake = vi.hoisted(() => ({ current: null as null | ReturnType<typeof createFakeChainDb> }));

vi.mock('@packrat/api/db', () => ({ createDb: () => fake.current?.db }));

import {
  createGear,
  gearMatchKey,
  gearUpdateFields,
  getGear,
  importGearFromPacks,
  listGear,
  ownsGear,
  type PackItemForGearImport,
  packItemMirrorFields,
  planGearImport,
  updateGear,
} from '../gearService';

const packItem = (
  over: Partial<PackItemForGearImport> & { id: string },
): PackItemForGearImport => ({
  name: 'Tent',
  category: 'shelter',
  weight: 1200,
  weightUnit: 'g',
  quantity: 1,
  image: null,
  catalogItemId: null,
  ...over,
});

const gearRow = (over: Record<string, unknown> = {}) => ({
  id: 'g1',
  userId: 'u1',
  name: 'Tent',
  category: 'shelter',
  brand: null,
  weight: 1200,
  weightUnit: 'g',
  quantity: 1,
  image: null,
  purchasePrice: null,
  purchaseDate: null,
  notes: null,
  status: 'active',
  catalogItemId: null,
  deleted: false,
  createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  ...over,
});

let ids = 0;
const newId = () => `new-${++ids}`;

beforeEach(() => {
  ids = 0;
  fake.current = createFakeChainDb();
});

describe('gearMatchKey', () => {
  it('matches on the catalog product when there is one', () => {
    expect(gearMatchKey({ name: 'Anything', catalogItemId: 42 })).toBe('catalog:42');
  });

  it('matches on the trimmed, lower-cased, space-collapsed name otherwise', () => {
    expect(gearMatchKey({ name: '  Big   Agnes Tent ', catalogItemId: null })).toBe(
      'name:big agnes tent',
    );
  });
});

describe('planGearImport', () => {
  it('creates one gear item per distinct item and links every pack item to it', () => {
    const plan = planGearImport({
      userId: 'u1',
      packItems: [
        packItem({ id: 'p1', catalogItemId: 7, quantity: 1 }),
        packItem({ id: 'p2', catalogItemId: 7, quantity: 2 }),
        packItem({ id: 'p3', name: 'stove', catalogItemId: null }),
        packItem({ id: 'p4', name: 'Stove ', catalogItemId: null }),
      ],
      existingGear: [],
      newId,
    });

    expect(plan.creates.map((c) => [c.id, c.name, c.quantity])).toEqual([
      ['new-1', 'Tent', 2],
      ['new-2', 'stove', 1],
    ]);
    expect(plan.links).toEqual([
      { packItemId: 'p1', gearItemId: 'new-1' },
      { packItemId: 'p2', gearItemId: 'new-1' },
      { packItemId: 'p3', gearItemId: 'new-2' },
      { packItemId: 'p4', gearItemId: 'new-2' },
    ]);
    expect(plan.creates[0]).toMatchObject({ userId: 'u1', status: 'active', catalogItemId: 7 });
  });

  it('links to gear the user already owns instead of creating a duplicate', () => {
    const plan = planGearImport({
      userId: 'u1',
      packItems: [packItem({ id: 'p1', catalogItemId: 7 }), packItem({ id: 'p2', name: 'tent' })],
      existingGear: [
        { id: 'g-cat', name: 'Old name', catalogItemId: 7 },
        { id: 'g-name', name: 'Tent', catalogItemId: null },
        { id: 'g-name-dupe', name: 'TENT', catalogItemId: null },
      ],
      newId,
    });

    expect(plan.creates).toEqual([]);
    expect(plan.links).toEqual([
      { packItemId: 'p1', gearItemId: 'g-cat' },
      { packItemId: 'p2', gearItemId: 'g-name' },
    ]);
  });

  it('never creates gear with a quantity below one', () => {
    const plan = planGearImport({
      userId: 'u1',
      packItems: [packItem({ id: 'p1', quantity: 0 })],
      existingGear: [],
      newId,
    });
    expect(plan.creates[0]?.quantity).toBe(1);
  });
});

describe('gearUpdateFields', () => {
  it('copies only the fields present and parses the purchase date', () => {
    expect(
      gearUpdateFields({
        name: 'Tent',
        category: null,
        brand: 'Nemo',
        weight: 900,
        weightUnit: 'oz',
        quantity: 2,
        image: 'img',
        purchasePrice: 300,
        purchaseDate: '2026-11-01T00:00:00.000Z',
        notes: 'n',
        status: 'retired',
        catalogItemId: 3,
        deleted: true,
      }),
    ).toEqual({
      name: 'Tent',
      category: null,
      brand: 'Nemo',
      weight: 900,
      weightUnit: 'oz',
      quantity: 2,
      image: 'img',
      purchasePrice: 300,
      purchaseDate: new Date('2026-11-01T00:00:00.000Z'),
      notes: 'n',
      status: 'retired',
      catalogItemId: 3,
      deleted: true,
    });
  });

  it('clears the purchase date when it is null and leaves absent fields out', () => {
    expect(gearUpdateFields({ purchaseDate: null })).toEqual({ purchaseDate: null });
    expect(gearUpdateFields({})).toEqual({});
  });
});

describe('packItemMirrorFields', () => {
  it('mirrors name, weight, unit and photo but not category or notes', () => {
    expect(
      packItemMirrorFields({
        name: 'Tent',
        weight: 1,
        weightUnit: 'kg',
        image: null,
        category: 'x',
        notes: 'y',
      }),
    ).toEqual({ name: 'Tent', weight: 1, weightUnit: 'kg', image: null });
    expect(packItemMirrorFields({ category: 'x' })).toEqual({});
  });
});

describe('importGearFromPacks', () => {
  it('takes the per-user lock, then does nothing when every pack item is already linked', async () => {
    fake.current?.queue(undefined, []);
    await expect(importGearFromPacks('u1')).resolves.toEqual({ created: 0, linked: 0 });
    expect(fake.current?.calls.map((c) => c.method)).toEqual([
      'execute',
      'select',
      'from',
      'innerJoin',
      'where',
    ]);
  });

  it('creates missing gear and links pack items in one update per gear item', async () => {
    fake.current?.queue(
      undefined, // advisory lock
      [
        packItem({ id: 'p1', catalogItemId: 7 }),
        packItem({ id: 'p2', catalogItemId: 7 }),
        packItem({ id: 'p3', name: 'Stove' }),
      ],
      [{ id: 'g-stove', name: 'stove', catalogItemId: null }],
    );

    await expect(importGearFromPacks('u1')).resolves.toEqual({ created: 1, linked: 3 });

    const inserted = fake.current?.argsOf('tx', 'values')?.[0];
    expect(inserted).toHaveLength(1);
    expect(inserted).toEqual([expect.objectContaining({ userId: 'u1', catalogItemId: 7 })]);
    const linkSets = fake.current?.calls.filter((c) => c.tag === 'tx' && c.method === 'set');
    expect(linkSets?.map((c) => c.args[0])).toEqual([
      { gearItemId: expect.any(String) },
      { gearItemId: 'g-stove' },
    ]);
  });

  it('skips the insert when everything matches existing gear', async () => {
    fake.current?.queue(
      undefined, // advisory lock
      [packItem({ id: 'p1' })],
      [{ id: 'g1', name: 'Tent', catalogItemId: null }],
    );
    await expect(importGearFromPacks('u1')).resolves.toEqual({ created: 0, linked: 1 });
    expect(fake.current?.calls.some((c) => c.method === 'insert')).toBe(false);
  });
});

describe('listGear', () => {
  it('fills the inventory from packs the first time, then lists gear with its packs', async () => {
    fake.current?.queue(
      [], // no gear row has ever existed
      undefined, // import: advisory lock
      [], // import: nothing unlinked
      [gearRow({ id: 'g1' }), gearRow({ id: 'g2' })],
      [
        { gearItemId: 'g1', packId: 'pa' },
        { gearItemId: 'g1', packId: 'pa' },
        { gearItemId: 'g1', packId: 'pb' },
        { gearItemId: null, packId: 'pc' },
      ],
    );

    const items = await listGear('u1');

    expect(fake.current?.tags()).toContain('tx');
    expect(items.map((i) => [i.id, i.packIds])).toEqual([
      ['g1', ['pa', 'pb']],
      ['g2', []],
    ]);
  });

  it('does not re-import once the user has had any gear', async () => {
    fake.current?.queue([{ id: 'g-old' }], [], []);
    await expect(listGear('u1')).resolves.toEqual([]);
    expect(fake.current?.tags()).not.toContain('gear.import.unlinked');
  });
});

describe('getGear', () => {
  it('returns null when the item is not the caller’s', async () => {
    fake.current?.queue([]);
    await expect(getGear({ userId: 'u1', id: 'nope' })).resolves.toBeNull();
  });
});

describe('createGear', () => {
  const body = { id: 'g1', name: 'Tent', weight: 1200, weightUnit: 'g' as const };

  it('inserts idempotently and returns the stored row with defaults', async () => {
    fake.current?.queue(undefined, [gearRow()], []);
    const result = await createGear({ userId: 'u1', body });

    expect(result).toEqual({ ok: true, item: expect.objectContaining({ id: 'g1', packIds: [] }) });
    expect(fake.current?.argsOf('gear.create', 'values')?.[0]).toMatchObject({
      quantity: 1,
      status: 'active',
      purchaseDate: null,
      catalogItemId: null,
    });
    expect(fake.current?.argsOf('gear.create', 'onConflictDoNothing')).toBeTruthy();
  });

  it('keeps provided optional fields', async () => {
    fake.current?.queue(undefined, [gearRow()], []);
    await createGear({
      userId: 'u1',
      body: {
        ...body,
        quantity: 3,
        status: 'retired',
        purchaseDate: '2026-01-02T00:00:00.000Z',
        catalogItemId: 9,
        brand: 'Nemo',
      },
    });
    expect(fake.current?.argsOf('gear.create', 'values')?.[0]).toMatchObject({
      quantity: 3,
      status: 'retired',
      purchaseDate: new Date('2026-01-02T00:00:00.000Z'),
      catalogItemId: 9,
      brand: 'Nemo',
    });
  });

  it('reports a conflict when the id belongs to someone else', async () => {
    fake.current?.queue(undefined, []);
    await expect(createGear({ userId: 'u1', body })).resolves.toEqual({
      ok: false,
      reason: 'conflict',
    });
  });
});

describe('updateGear', () => {
  it('returns null for gear the caller does not own', async () => {
    fake.current?.queue([]);
    await expect(updateGear({ userId: 'u1', id: 'g1', body: { name: 'x' } })).resolves.toBeNull();
    expect(fake.current?.tags()).not.toContain('gear.update');
  });

  it('updates the gear and mirrors weight onto every pack item carrying it', async () => {
    fake.current?.queue(
      [gearRow()],
      [],
      undefined, // gear update
      [{ packId: 'pa' }], // own packs carrying it
      undefined, // mirror update
      undefined, // recordPackChange
      [gearRow({ weight: 900 })],
      [],
    );
    const item = await updateGear({ userId: 'u1', id: 'g1', body: { weight: 900, notes: 'n' } });

    expect(item?.weight).toBe(900);
    expect(fake.current?.argsOf('gear.update', 'set')?.[0]).toMatchObject({
      weight: 900,
      notes: 'n',
    });
    expect(fake.current?.argsOf('gear.update.mirror', 'set')?.[0]).toMatchObject({ weight: 900 });
    expect(fake.current?.argsOf('packs.recordChange', 'set')?.[0]).toMatchObject({
      lastChangedByUserId: 'u1',
    });
  });

  it('skips the pack mirror when no mirrored field changed', async () => {
    fake.current?.queue([gearRow()], [], undefined, [gearRow({ status: 'retired' })], []);
    await updateGear({ userId: 'u1', id: 'g1', body: { status: 'retired' } });
    expect(fake.current?.tags()).not.toContain('gear.update.mirror');
  });
});

describe('ownsGear', () => {
  it('is true for the caller’s gear', async () => {
    fake.current?.queue([{ id: 'g1' }]);
    await expect(ownsGear({ userId: 'u1', gearItemId: 'g1' })).resolves.toBe(true);
  });

  it('is false for gear that is missing or someone else’s', async () => {
    fake.current?.queue([]);
    await expect(ownsGear({ userId: 'u1', gearItemId: 'g-other' })).resolves.toBe(false);
  });
});

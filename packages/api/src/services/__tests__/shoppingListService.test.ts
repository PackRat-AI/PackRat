import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeChainDb } from './fakeChainDb';

const fake = vi.hoisted(() => ({ current: null as null | ReturnType<typeof createFakeChainDb> }));

vi.mock('@packrat/api/db', () => ({ createDb: () => fake.current?.db }));

import {
  createShoppingItem,
  gearFromPurchase,
  getShoppingItem,
  listShoppingItems,
  purchaseTransition,
  shoppingUpdateFields,
  updateShoppingItem,
} from '../shoppingListService';

const row = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  userId: 'u1',
  name: 'Stove',
  category: 'cooking',
  brand: 'MSR',
  quantity: 1,
  weight: 83,
  weightUnit: 'g' as const,
  image: 'img',
  estimatedPrice: 49.95,
  notes: null,
  catalogItemId: 12,
  packId: null,
  packItemId: null,
  purchasedAt: null as Date | null,
  gearItemId: null as string | null,
  deleted: false,
  createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  ...over,
});

const PURCHASED = '2026-12-02T10:00:00.000Z';

beforeEach(() => {
  fake.current = createFakeChainDb();
});

describe('purchaseTransition', () => {
  it('detects ticking off, unticking, and no change', () => {
    expect(
      purchaseTransition({ existing: { purchasedAt: null }, body: { purchasedAt: PURCHASED } }),
    ).toBe('purchase');
    expect(
      purchaseTransition({ existing: { purchasedAt: new Date() }, body: { purchasedAt: null } }),
    ).toBe('unpurchase');
    expect(
      purchaseTransition({
        existing: { purchasedAt: new Date() },
        body: { purchasedAt: PURCHASED },
      }),
    ).toBe('none');
    expect(
      purchaseTransition({ existing: { purchasedAt: null }, body: { purchasedAt: null } }),
    ).toBe('none');
    expect(purchaseTransition({ existing: { purchasedAt: null }, body: { name: 'x' } })).toBe(
      'none',
    );
  });
});

describe('gearFromPurchase', () => {
  it('carries the item details and the estimated price as the price paid', () => {
    const at = new Date(PURCHASED);
    expect(
      gearFromPurchase({ item: row(), userId: 'u1', gearItemId: 'g1', purchasedAt: at }),
    ).toEqual({
      id: 'g1',
      userId: 'u1',
      name: 'Stove',
      category: 'cooking',
      brand: 'MSR',
      weight: 83,
      weightUnit: 'g',
      quantity: 1,
      image: 'img',
      purchasePrice: 49.95,
      purchaseDate: at,
      notes: null,
      catalogItemId: 12,
      status: 'active',
    });
  });

  it('defaults a missing weight to zero grams', () => {
    const gear = gearFromPurchase({
      item: row({ weight: null, weightUnit: null }),
      userId: 'u1',
      gearItemId: 'g1',
      purchasedAt: new Date(),
    });
    expect([gear.weight, gear.weightUnit]).toEqual([0, 'g']);
  });
});

describe('shoppingUpdateFields', () => {
  it('copies only present fields', () => {
    const all = {
      name: 'a',
      category: null,
      brand: null,
      quantity: 2,
      weight: 1,
      weightUnit: 'oz' as const,
      image: null,
      estimatedPrice: 3,
      notes: 'n',
      catalogItemId: null,
      packId: 'p',
      packItemId: 'pi',
      deleted: true,
    };
    expect(shoppingUpdateFields(all)).toEqual(all);
    expect(shoppingUpdateFields({ purchasedAt: PURCHASED })).toEqual({});
  });
});

describe('listShoppingItems / getShoppingItem', () => {
  it('lists the caller’s live items', async () => {
    fake.current?.queue([row()]);
    await expect(listShoppingItems('u1')).resolves.toEqual([row()]);
  });

  it('returns null for an item that is not the caller’s', async () => {
    fake.current?.queue([]);
    await expect(getShoppingItem({ userId: 'u1', id: 'x' })).resolves.toBeNull();
  });
});

describe('createShoppingItem', () => {
  it('inserts idempotently with defaults', async () => {
    fake.current?.queue(undefined, [row()]);
    await expect(
      createShoppingItem({ userId: 'u1', body: { id: 's1', name: 'Stove' } }),
    ).resolves.toEqual({
      ok: true,
      item: row(),
    });
    expect(fake.current?.argsOf('shopping.create', 'values')?.[0]).toMatchObject({
      quantity: 1,
      estimatedPrice: null,
      packItemId: null,
    });
    expect(fake.current?.argsOf('shopping.create', 'onConflictDoNothing')).toBeTruthy();
  });

  it('keeps provided fields', async () => {
    fake.current?.queue(undefined, [row()]);
    await createShoppingItem({
      userId: 'u1',
      body: {
        id: 's1',
        name: 'Stove',
        quantity: 2,
        estimatedPrice: 10,
        packId: 'p',
        packItemId: 'pi',
        catalogItemId: 4,
      },
    });
    expect(fake.current?.argsOf('shopping.create', 'values')?.[0]).toMatchObject({
      quantity: 2,
      estimatedPrice: 10,
      packId: 'p',
      packItemId: 'pi',
      catalogItemId: 4,
    });
  });

  it('reports a conflict when the id belongs to someone else', async () => {
    fake.current?.queue(undefined, []);
    await expect(
      createShoppingItem({ userId: 'u1', body: { id: 's1', name: 'x' } }),
    ).resolves.toEqual({
      ok: false,
      reason: 'conflict',
    });
  });
});

describe('updateShoppingItem', () => {
  it('returns null when the item is not the caller’s', async () => {
    fake.current?.queue([]);
    await expect(
      updateShoppingItem({ userId: 'u1', id: 's1', body: { name: 'x' } }),
    ).resolves.toBeNull();
  });

  it('ticking off creates the gear item with the client id and links the pack item', async () => {
    const updated = row({ purchasedAt: new Date(PURCHASED), gearItemId: 'g-client' });
    fake.current?.queue(
      [row({ packItemId: 'pi-1' })],
      undefined, // gear insert
      [{ id: 'g-client' }], // the gear is the caller's
      undefined,
      undefined,
      [updated],
    );

    const result = await updateShoppingItem({
      userId: 'u1',
      id: 's1',
      body: {
        purchasedAt: PURCHASED,
        gearItemId: 'g-client',
      },
    });

    expect(result).toEqual(updated);
    expect(fake.current?.argsOf('shopping.purchase.gear', 'values')?.[0]).toMatchObject({
      id: 'g-client',
      purchasePrice: 49.95,
      purchaseDate: new Date(PURCHASED),
    });
    expect(fake.current?.argsOf('shopping.purchase.gear', 'onConflictDoNothing')).toBeTruthy();
    expect(fake.current?.argsOf('shopping.purchase.link', 'set')?.[0]).toMatchObject({
      gearItemId: 'g-client',
    });
    expect(fake.current?.argsOf('shopping.update', 'set')?.[0]).toMatchObject({
      purchasedAt: new Date(PURCHASED),
      gearItemId: 'g-client',
    });
  });

  it('ticking off without a client id mints one and skips the pack link', async () => {
    fake.current?.queue([row()], undefined, [{ id: 'minted' }], undefined, [row()]);
    await updateShoppingItem({
      userId: 'u1',
      id: 's1',
      body: { purchasedAt: PURCHASED, estimatedPrice: 40 },
    });
    const gear = fake.current?.argsOf('shopping.purchase.gear', 'values')?.[0];
    expect(gear).toMatchObject({ id: expect.any(String), purchasePrice: 40 });
    expect(fake.current?.tags()).not.toContain('shopping.purchase.link');
  });

  it('never links to a client gear id that is already someone else’s gear', async () => {
    fake.current?.queue(
      [row({ packItemId: 'pi-1' })],
      undefined, // insert skipped on conflict
      [], // the id is not the caller's
      undefined, // insert with a fresh id
      undefined,
      undefined,
      [row()],
    );
    await updateShoppingItem({
      userId: 'u1',
      id: 's1',
      body: { purchasedAt: PURCHASED, gearItemId: 'g-foreign' },
    });

    const inserts = fake.current?.calls.filter(
      (c) => c.tag === 'shopping.purchase.gear' && c.method === 'values',
    );
    const freshId = (inserts?.[1]?.args[0] as { id: string }).id;
    expect(freshId).not.toBe('g-foreign');
    expect(fake.current?.argsOf('shopping.purchase.link', 'set')?.[0]).toMatchObject({
      gearItemId: freshId,
    });
    expect(fake.current?.argsOf('shopping.update', 'set')?.[0]).toMatchObject({
      gearItemId: freshId,
    });
  });

  it('unticking removes the gear the purchase created and unlinks the pack', async () => {
    fake.current?.queue(
      [row({ purchasedAt: new Date(PURCHASED), gearItemId: 'g1' })],
      undefined,
      undefined,
      undefined,
      [row()],
    );
    await updateShoppingItem({ userId: 'u1', id: 's1', body: { purchasedAt: null } });

    expect(fake.current?.argsOf('shopping.unpurchase.gear', 'set')?.[0]).toMatchObject({
      deleted: true,
    });
    expect(fake.current?.argsOf('shopping.unpurchase.unlink', 'set')?.[0]).toMatchObject({
      gearItemId: null,
    });
    expect(fake.current?.argsOf('shopping.update', 'set')?.[0]).toMatchObject({
      purchasedAt: null,
      gearItemId: null,
    });
  });

  it('unticking an item with no gear only clears the purchase', async () => {
    fake.current?.queue([row({ purchasedAt: new Date(PURCHASED) })], undefined, [row()]);
    await updateShoppingItem({ userId: 'u1', id: 's1', body: { purchasedAt: null } });
    expect(fake.current?.tags()).not.toContain('shopping.unpurchase.gear');
  });

  it('a plain edit touches only the shopping item', async () => {
    fake.current?.queue([row()], undefined, [row({ notes: 'n' })]);
    await updateShoppingItem({ userId: 'u1', id: 's1', body: { notes: 'n' } });
    expect(fake.current?.tags()).toEqual(['shopping.get', 'shopping.update']);
  });
});

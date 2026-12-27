import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeChainDb } from './fakeChainDb';

const fake = vi.hoisted(() => ({ current: null as null | ReturnType<typeof createFakeChainDb> }));

vi.mock('@packrat/api/db', () => ({ createDb: () => fake.current?.db }));

import { isImageReferenced } from '../imageReferenceService';

const args = { image: 'img/key.jpg', exceptPackItemId: 'pi-1' };

beforeEach(() => {
  fake.current = createFakeChainDb();
});

describe('isImageReferenced', () => {
  it('is true when another pack item uses the key, without checking further', async () => {
    fake.current?.queue([{ id: 'pi-2' }]);
    await expect(isImageReferenced(args)).resolves.toBe(true);
    expect(fake.current?.tags()).toEqual(['images.referencedByPackItem']);
  });

  it('is true when only a gear item uses the key', async () => {
    fake.current?.queue([], [{ id: 'g1' }]);
    await expect(isImageReferenced(args)).resolves.toBe(true);
    expect(fake.current?.tags()).toEqual([
      'images.referencedByPackItem',
      'images.referencedByGear',
    ]);
  });

  it('is true when only a shopping item uses the key', async () => {
    fake.current?.queue([], [], [{ id: 's1' }]);
    await expect(isImageReferenced(args)).resolves.toBe(true);
  });

  it('is false when nothing else uses the key', async () => {
    fake.current?.queue([], [], []);
    await expect(isImageReferenced(args)).resolves.toBe(false);
    expect(fake.current?.tags()).toEqual([
      'images.referencedByPackItem',
      'images.referencedByGear',
      'images.referencedByShoppingItem',
    ]);
  });
});

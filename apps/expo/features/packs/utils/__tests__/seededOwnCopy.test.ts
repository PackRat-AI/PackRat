import { describe, expect, it } from 'vitest';
import { isOwnSeededPack, storeHasSeededItems } from '../seededOwnCopy';

describe('isOwnSeededPack', () => {
  it('is true when the seeded pack belongs to the signed-in user', () => {
    expect(isOwnSeededPack({ pack: { id: 'p1', userId: 'u1' }, userId: 'u1' })).toBe(true);
  });

  it("is false for someone else's pack", () => {
    expect(isOwnSeededPack({ pack: { id: 'p1', userId: 'u2' }, userId: 'u1' })).toBe(false);
  });

  it('is false with no seeded pack or no signed-in user', () => {
    expect(isOwnSeededPack({ pack: undefined, userId: 'u1' })).toBe(false);
    expect(isOwnSeededPack({ pack: { id: 'p1', userId: 'u1' }, userId: undefined })).toBe(false);
  });

  it('is false when the seeded data has no string userId', () => {
    expect(isOwnSeededPack({ pack: { id: 'p1' }, userId: 'u1' })).toBe(false);
    expect(isOwnSeededPack({ pack: { id: 'p1', userId: 7 }, userId: 'u1' })).toBe(false);
  });
});

describe('storeHasSeededItems', () => {
  it('waits while the store holds fewer items than the seeded copy', () => {
    expect(storeHasSeededItems({ storeItemCount: 2, seededItemCount: 5 })).toBe(false);
  });

  it('is ready once the store holds at least the seeded item count', () => {
    expect(storeHasSeededItems({ storeItemCount: 5, seededItemCount: 5 })).toBe(true);
    expect(storeHasSeededItems({ storeItemCount: 6, seededItemCount: 5 })).toBe(true);
  });

  it('is ready when there is no seeded copy', () => {
    expect(storeHasSeededItems({ storeItemCount: 0, seededItemCount: undefined })).toBe(true);
  });
});

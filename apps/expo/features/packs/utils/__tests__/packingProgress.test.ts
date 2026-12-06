import { describe, expect, it } from 'vitest';
import { computePackingProgress } from '../packingProgress';

describe('computePackingProgress', () => {
  it('counts packed items among the current items', () => {
    expect(
      computePackingProgress({ itemIds: ['a', 'b', 'c'], packedState: { a: true, b: false } }),
    ).toEqual({ packed: 1, total: 3 });
  });

  it('ignores packed ids for items no longer in the pack', () => {
    expect(
      computePackingProgress({ itemIds: ['a'], packedState: { a: true, gone: true } }),
    ).toEqual({ packed: 1, total: 1 });
  });

  it('reports nothing packed when there is no packed state', () => {
    expect(computePackingProgress({ itemIds: ['a', 'b'], packedState: undefined })).toEqual({
      packed: 0,
      total: 2,
    });
  });

  it('handles an empty pack', () => {
    expect(computePackingProgress({ itemIds: [], packedState: { a: true } })).toEqual({
      packed: 0,
      total: 0,
    });
  });
});

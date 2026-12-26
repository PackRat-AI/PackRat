import { describe, expect, it } from 'vitest';
import { createPendingCopyIds, isDefinitiveDuplicateFailure } from '../pendingCopyIds';

function sequentialIds() {
  let n = 0;
  return () => {
    n += 1;
    return `copy-${n}`;
  };
}

describe('createPendingCopyIds', () => {
  it('reuses the pending id for the same source pack until released', () => {
    const ids = createPendingCopyIds(sequentialIds());
    expect(ids.idFor('a')).toBe('copy-1');
    expect(ids.idFor('a')).toBe('copy-1');
  });

  it('gives each source pack its own id', () => {
    const ids = createPendingCopyIds(sequentialIds());
    expect(ids.idFor('a')).toBe('copy-1');
    expect(ids.idFor('b')).toBe('copy-2');
    expect(ids.idFor('a')).toBe('copy-1');
  });

  it('hands out a fresh id after release', () => {
    const ids = createPendingCopyIds(sequentialIds());
    expect(ids.idFor('a')).toBe('copy-1');
    ids.release('a');
    expect(ids.idFor('a')).toBe('copy-2');
  });

  it('releasing one source pack leaves the others pending', () => {
    const ids = createPendingCopyIds(sequentialIds());
    ids.idFor('a');
    ids.idFor('b');
    ids.release('a');
    expect(ids.idFor('b')).toBe('copy-2');
  });
});

describe('isDefinitiveDuplicateFailure', () => {
  it('treats gone and id clash as definitive', () => {
    expect(isDefinitiveDuplicateFailure(404)).toBe(true);
    expect(isDefinitiveDuplicateFailure(409)).toBe(true);
  });

  it('treats server errors and lost responses as uncertain', () => {
    expect(isDefinitiveDuplicateFailure(500)).toBe(false);
    expect(isDefinitiveDuplicateFailure(undefined)).toBe(false);
  });
});

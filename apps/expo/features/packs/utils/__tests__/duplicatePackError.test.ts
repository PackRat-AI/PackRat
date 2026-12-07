import { describe, expect, it } from 'vitest';
import {
  classifyDuplicatePackFailure,
  DuplicatePackError,
  FEATURE_EARLY_ACCESS_CODE,
} from '../duplicatePackError';

describe('classifyDuplicatePackFailure', () => {
  it('treats a 403 carrying the early-access code as early-access', () => {
    expect(
      classifyDuplicatePackFailure({ status: 403, value: { code: FEATURE_EARLY_ACCESS_CODE } }),
    ).toBe('early-access');
  });

  it('treats a 403 without the early-access code as a plain failure', () => {
    expect(classifyDuplicatePackFailure({ status: 403, value: { code: 'FORBIDDEN' } })).toBe(
      'failed',
    );
    expect(classifyDuplicatePackFailure({ status: 403, value: 'Forbidden' })).toBe('failed');
    expect(classifyDuplicatePackFailure({ status: 403, value: null })).toBe('failed');
    expect(classifyDuplicatePackFailure({ status: 403, value: { code: 42 } })).toBe('failed');
  });

  it('treats a 404 as unavailable', () => {
    expect(classifyDuplicatePackFailure({ status: 404, value: { error: 'Pack not found' } })).toBe(
      'unavailable',
    );
  });

  it('treats a conflict, server error or missing status as a plain failure', () => {
    expect(classifyDuplicatePackFailure({ status: 409 })).toBe('failed');
    expect(classifyDuplicatePackFailure({ status: 500 })).toBe('failed');
    expect(classifyDuplicatePackFailure({})).toBe('failed');
  });
});

describe('DuplicatePackError', () => {
  it('carries the classified kind, status and error code', () => {
    const error = new DuplicatePackError({
      sourcePackId: 'p1',
      status: 403,
      value: { code: FEATURE_EARLY_ACCESS_CODE },
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DuplicatePackError');
    expect(error.kind).toBe('early-access');
    expect(error.httpStatus).toBe(403);
    expect(error.errorCode).toBe(FEATURE_EARLY_ACCESS_CODE);
    expect(error.message).toBe('Failed to duplicate pack p1 (status 403)');
  });

  it('reports an unknown status when the request never got a response', () => {
    const error = new DuplicatePackError({ sourcePackId: 'p2' });
    expect(error.kind).toBe('failed');
    expect(error.httpStatus).toBeUndefined();
    expect(error.errorCode).toBeUndefined();
    expect(error.message).toBe('Failed to duplicate pack p2 (status unknown)');
  });
});

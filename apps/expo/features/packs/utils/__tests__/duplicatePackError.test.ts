import { describe, expect, it } from 'vitest';
import { classifyDuplicatePackFailure, DuplicatePackError } from '../duplicatePackError';

describe('classifyDuplicatePackFailure', () => {
  it('treats a 404 as unavailable', () => {
    expect(classifyDuplicatePackFailure({ status: 404 })).toBe('unavailable');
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
      status: 404,
      value: { error: 'Pack not found', code: 'NOT_FOUND' },
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DuplicatePackError');
    expect(error.kind).toBe('unavailable');
    expect(error.httpStatus).toBe(404);
    expect(error.errorCode).toBe('NOT_FOUND');
    expect(error.message).toBe('Failed to duplicate pack p1 (status 404)');
  });

  it('reports an unknown status when the request never got a response', () => {
    const error = new DuplicatePackError({ sourcePackId: 'p2' });
    expect(error.kind).toBe('failed');
    expect(error.httpStatus).toBeUndefined();
    expect(error.errorCode).toBeUndefined();
    expect(error.message).toBe('Failed to duplicate pack p2 (status unknown)');
  });
});

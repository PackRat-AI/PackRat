import { describe, expect, it } from 'vitest';
import { resolveFlagDecision } from '../resolveFlagDecision';

describe('resolveFlagDecision', () => {
  it('trusts a cached on value before the server answers', () => {
    expect(resolveFlagDecision({ cached: true, fresh: undefined, failed: false })).toEqual({
      enabled: true,
      resolved: true,
    });
  });

  it('waits on a cached off value until the server answers', () => {
    expect(resolveFlagDecision({ cached: false, fresh: undefined, failed: false })).toEqual({
      enabled: false,
      resolved: false,
    });
  });

  it('prefers the server answer over the cache, either way', () => {
    expect(resolveFlagDecision({ cached: false, fresh: true, failed: false })).toEqual({
      enabled: true,
      resolved: true,
    });
    expect(resolveFlagDecision({ cached: true, fresh: false, failed: false })).toEqual({
      enabled: false,
      resolved: true,
    });
  });

  it('settles on the cached off value when the server cannot be reached', () => {
    expect(resolveFlagDecision({ cached: false, fresh: undefined, failed: true })).toEqual({
      enabled: false,
      resolved: true,
    });
  });
});

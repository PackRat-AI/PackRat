import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const results = new Map<string, unknown[]>();
  const calls: { label: string; method: string; args: unknown[] }[] = [];
  const chain = (label: string): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === 'then') {
            const promise = Promise.resolve(results.get(label) ?? []);
            return promise.then.bind(promise);
          }
          return (...args: unknown[]) => {
            calls.push({ label, method: String(prop), args });
            return chain(label);
          };
        },
      },
    );
  return { results, calls, createDb: () => ({ tag: (label: string) => chain(label) }) };
});

vi.mock('@packrat/api/db', () => ({ createDb: mocks.createDb }));

import {
  canEditPackItems,
  canInviteToPack,
  canReadPack,
  getPackAccess,
  getPackRole,
  recordPackChange,
  resolvePackRole,
} from '../access';

beforeEach(() => {
  mocks.results.clear();
  mocks.calls.length = 0;
});

describe('resolvePackRole', () => {
  it('makes the pack’s user its owner, whatever the member row says', () => {
    expect(resolvePackRole({ ownerId: 'u1', memberRole: 'viewer', userId: 'u1' })).toBe('owner');
  });

  it('uses the member role for anyone else', () => {
    expect(resolvePackRole({ ownerId: 'u1', memberRole: 'editor', userId: 'u2' })).toBe('editor');
  });

  it('is null for someone with no membership', () => {
    expect(resolvePackRole({ ownerId: 'u1', memberRole: null, userId: 'u2' })).toBeNull();
  });
});

describe('permission matrix', () => {
  const roles = ['owner', 'editor', 'viewer', null] as const;

  it('lets every member read a private pack and keeps strangers out', () => {
    expect(roles.map((role) => canReadPack({ role, isPublic: false }))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('lets anyone read a public pack', () => {
    expect(roles.map((role) => canReadPack({ role, isPublic: true }))).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it('lets only the owner and editors change items', () => {
    expect(roles.map(canEditPackItems)).toEqual([true, true, false, false]);
  });

  it('lets editors invite only when the owner allows it', () => {
    expect(roles.map((role) => canInviteToPack({ role, editorsCanInvite: false }))).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(roles.map((role) => canInviteToPack({ role, editorsCanInvite: true }))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('getPackAccess', () => {
  it('returns null for a missing or deleted pack', async () => {
    expect(await getPackAccess({ packId: 'p1', userId: 'u2' })).toBeNull();
  });

  it('returns the pack and the caller’s member role', async () => {
    mocks.results.set('sharedPacks.getPackAccess', [
      { id: 'p1', userId: 'u1', isPublic: false, name: 'JMT', memberRole: 'viewer' },
    ]);
    expect(await getPackAccess({ packId: 'p1', userId: 'u2' })).toEqual({
      pack: { id: 'p1', userId: 'u1', isPublic: false, name: 'JMT' },
      role: 'viewer',
    });
  });

  it('reads the owner as owner even without a member row', async () => {
    mocks.results.set('sharedPacks.getPackAccess', [
      { id: 'p1', userId: 'u1', isPublic: false, name: 'JMT', memberRole: null },
    ]);
    expect((await getPackAccess({ packId: 'p1', userId: 'u1' }))?.role).toBe('owner');
  });
});

describe('getPackRole', () => {
  it('answers owner without querying', async () => {
    expect(await getPackRole({ packId: 'p1', ownerId: 'u1', userId: 'u1' })).toBe('owner');
    expect(mocks.calls).toHaveLength(0);
  });

  it('looks up the member row for anyone else', async () => {
    mocks.results.set('sharedPacks.getMemberRole', [{ role: 'editor' }]);
    expect(await getPackRole({ packId: 'p1', ownerId: 'u1', userId: 'u2' })).toBe('editor');
  });

  it('is null when there is no member row', async () => {
    expect(await getPackRole({ packId: 'p1', ownerId: 'u1', userId: 'u2' })).toBeNull();
  });
});

describe('recordPackChange', () => {
  it('stamps the time and the author on the pack', async () => {
    await recordPackChange({ packId: 'p1', userId: 'u2' });
    const set = mocks.calls.find((c) => c.label === 'packs.recordChange' && c.method === 'set');
    expect(set?.args[0]).toMatchObject({ lastChangedByUserId: 'u2', updatedAt: expect.any(Date) });
  });
});

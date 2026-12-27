import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ findMany: vi.fn() }));

vi.mock('@packrat/api/db', () => ({
  createDb: () => {
    const db = { tag: () => db, query: { packs: { findMany: state.findMany } } };
    return db;
  },
}));

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return {
    ...actual,
    and: (...args: unknown[]) => ({ and: args.filter((a) => a !== undefined) }),
    eq: (col: { name: string }, val: unknown) => ({ eq: [col.name, val] }),
    ne: (col: { name: string }, val: unknown) => ({ ne: [col.name, val] }),
    ilike: (col: { name: string }, val: unknown) => ({ ilike: [col.name, val] }),
  };
});

import { EXPLORE_DEFAULT_LIMIT, listExplorePacks } from '../packListService';

beforeEach(() => {
  state.findMany.mockReset();
  state.findMany.mockResolvedValue([]);
});

const whereOf = () => state.findMany.mock.calls[0]?.[0]?.where;

describe('listExplorePacks', () => {
  it("lists only other people's public, undeleted packs, first page by default", async () => {
    await listExplorePacks({ viewerId: 'me' });

    expect(whereOf()).toEqual({
      and: [{ eq: ['is_public', true] }, { eq: ['deleted', false] }, { ne: ['user_id', 'me'] }],
    });
    expect(state.findMany.mock.calls[0]?.[0]).toMatchObject({
      limit: EXPLORE_DEFAULT_LIMIT,
      offset: 0,
    });
  });

  it('narrows by name and category across every eligible pack, not one page', async () => {
    await listExplorePacks({
      viewerId: 'me',
      search: '  50%_off  ',
      category: 'hiking',
      limit: 20,
      offset: 40,
    });

    expect(whereOf().and).toEqual(
      expect.arrayContaining([
        { ilike: ['name', '%50\\%\\_off%'] },
        { eq: ['category', 'hiking'] },
      ]),
    );
    expect(state.findMany.mock.calls[0]?.[0]).toMatchObject({ limit: 20, offset: 40 });
  });

  it('ignores a blank search', async () => {
    await listExplorePacks({ viewerId: 'me', search: '   ' });

    expect(whereOf().and).toHaveLength(3);
  });
});

import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../catalogService';

const { execute } = vi.hoisted(() => ({
  execute: vi.fn(async (_query: string) => ({ rows: [] })),
}));

vi.mock('@packrat/api/db', () => ({
  createDb() {
    const db = drizzle(execute);
    return Object.assign(db, { tag: () => db });
  },
}));
vi.mock('@packrat/api/utils/env-validation', () => ({ getEnv: () => ({}) }));
vi.mock('@packrat/api/services/embeddingService', () => ({
  generateEmbedding: vi.fn(),
  generateManyEmbeddings: vi.fn(),
}));

describe('Catalog list query cost', () => {
  it('does not aggregate pack items for an explicit price sort', async () => {
    execute.mockClear();
    await new CatalogService().getCatalogItems({
      q: 'tent',
      limit: 20,
      offset: 20,
      sort: { field: 'price', order: 'asc' },
    });

    const queries = execute.mock.calls.map(([query]) => query);
    expect(queries).toHaveLength(2);
    expect(queries.join('\n')).not.toContain('pack_items');
    expect(queries.join('\n')).toMatch(
      /order by "catalog_items"\."price" asc, "catalog_items"\."id" desc limit/,
    );
  });

  it.each([
    undefined,
    { field: 'usage', order: 'asc' } as const,
  ])('still uses pack-item popularity for default and explicit usage sorts (%j)', async (sort) => {
    execute.mockClear();
    await new CatalogService().getCatalogItems({ sort });
    const queries = execute.mock.calls.map(([query]) => query);
    expect(queries.filter((query) => query.includes('FROM pack_items'))).toHaveLength(1);
    expect(queries.join('\n')).toMatch(
      /order by COALESCE\(pack_item_counts\.count, 0\) (asc|desc)/,
    );
  });
});

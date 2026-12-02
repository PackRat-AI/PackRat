import { beforeEach, describe, expect, it, vi } from 'vitest';

const getCatalogItems = vi.fn();
const vectorSearch = vi.fn();

vi.mock('@packrat/api/services', () => ({
  AIService: class AIService {},
  WeatherService: class WeatherService {},
  CatalogService: class CatalogService {
    getCatalogItems = getCatalogItems;
    vectorSearch = vectorSearch;
  },
}));

vi.mock('@packrat/api/services/executeSqlAiTool', () => ({
  executeSqlAiTool: vi.fn(),
}));

const { createTools } = await import('../tools');

type CatalogToolInput = { query?: string; category?: string; limit?: number; offset?: number };

async function runGetCatalogItems(input: CatalogToolInput) {
  const tools = await createTools('user-1');
  const execute = tools.getCatalogItems.execute;
  if (!execute) throw new Error('getCatalogItems has no execute');
  return execute(input, { toolCallId: 'call-1', messages: [], context: {} });
}

const page = <T>(items: T[]) => ({
  items,
  total: items.length,
  limit: 10,
  offset: 0,
  nextOffset: 10,
});
const tent = { id: 42, name: 'MSR Remote 2', similarity: 0.81 };

describe('getCatalogItems tool fallback (#3078)', () => {
  beforeEach(() => {
    getCatalogItems.mockReset();
    vectorSearch.mockReset();
  });

  it('retries as a meaning-based search when a keyword query finds nothing', async () => {
    getCatalogItems.mockResolvedValue(page([]));
    vectorSearch.mockResolvedValue(page([tent]));

    const result = await runGetCatalogItems({
      query: ' ultralight two-person tent ',
      category: 'shelter',
    });

    expect(vectorSearch).toHaveBeenCalledWith({
      q: 'ultralight two-person tent',
      opts: { limit: 10, offset: 0 },
    });
    expect(result).toEqual({ success: true, fallback: 'catalogVectorSearch', data: page([tent]) });
  });

  it('returns keyword results untouched when they are non-empty', async () => {
    getCatalogItems.mockResolvedValue(page([{ id: 1, name: 'MSR Hubba Hubba' }]));

    const result = await runGetCatalogItems({ query: 'Hubba Hubba' });

    expect(vectorSearch).toHaveBeenCalledTimes(0);
    expect(result).toEqual({ success: true, data: page([{ id: 1, name: 'MSR Hubba Hubba' }]) });
  });

  it('does not fall back without a query, or when paging past the first page', async () => {
    getCatalogItems.mockResolvedValue(page([]));

    await runGetCatalogItems({ category: 'shelter' });
    await runGetCatalogItems({ query: '   ' });
    await runGetCatalogItems({ query: 'tent', offset: 20 });

    expect(vectorSearch).toHaveBeenCalledTimes(0);
  });

  it('returns the empty keyword result when the meaning-based search is empty too', async () => {
    getCatalogItems.mockResolvedValue(page([]));
    vectorSearch.mockResolvedValue(page([]));

    const result = await runGetCatalogItems({ query: 'unobtainium tent' });

    expect(result).toEqual({ success: true, data: page([]) });
  });

  it('reports a failure when the fallback search throws', async () => {
    getCatalogItems.mockResolvedValue(page([]));
    vectorSearch.mockRejectedValue(new Error('embeddings down'));

    const result = await runGetCatalogItems({ query: 'tent' });

    expect(result).toEqual({ success: false, error: 'embeddings down' });
  });
});

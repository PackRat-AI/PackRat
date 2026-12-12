import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../functions/packs/[[path]]';
import {
  formatGrams,
  formatItemWeight,
  packUnitSystem,
  parsePackId,
  type SharedPack,
  sharedPackAppUrl,
  sharedPackDescription,
  sharedPackMetaTags,
  toSharedPack,
} from '../lib/shared-pack';
import worker, { type Env } from '../worker/index';

const ID = 'd0b6c7a2-1f3e-4a5b-9c8d-7e6f5a4b3c2d';

const item = (overrides: Partial<SharedPack['categories'][number]['items'][number]> = {}) => ({
  name: 'Tent',
  weight: 1.2,
  weightUnit: 'kg' as const,
  quantity: 1,
  worn: false,
  consumable: false,
  ...overrides,
});

const pack: SharedPack = {
  id: ID,
  name: 'JMT thru-hike',
  description: 'Two weeks in the Sierra.',
  category: 'hiking',
  itemCount: 2,
  totalGrams: 1700,
  baseGrams: 1200,
  wornGrams: 500,
  consumableGrams: 0,
  categories: [
    { name: 'Shelter', totalGrams: 1200, items: [item()] },
    {
      name: null,
      totalGrams: 500,
      items: [item({ name: 'Boots', weight: 500, weightUnit: 'g', worn: true })],
    },
  ],
};

function metaContent(tags: ReturnType<typeof sharedPackMetaTags>, key: string): string | undefined {
  return tags.find((tag) => ('property' in tag ? tag.property : tag.name) === key)?.content;
}

describe('parsePackId', () => {
  it('reads the id from a share path, with or without a trailing slash', () => {
    expect(parsePackId(`/packs/${ID}`)).toBe(ID);
    expect(parsePackId('/packs/pack_123/')).toBe('pack_123');
  });

  it('rejects paths that are not a well-formed share link', () => {
    expect(parsePackId('/packs')).toBeNull();
    expect(parsePackId('/packs/')).toBeNull();
    expect(parsePackId('/packs/a/b')).toBeNull();
    expect(parsePackId('/packs/has%20space')).toBeNull();
    expect(parsePackId(`/packs/${'x'.repeat(65)}`)).toBeNull();
  });
});

describe('sharedPackAppUrl', () => {
  it('opens the app on the scheme path the apps parse', () => {
    expect(sharedPackAppUrl(ID)).toBe(`packrat://pack/${ID}`);
  });
});

describe('toSharedPack', () => {
  it('accepts a public pack and rejects anything else', () => {
    expect(toSharedPack(pack)).toEqual(pack);
    expect(toSharedPack({ ...pack, categories: 'nope' })).toBeUndefined();
    expect(toSharedPack(null)).toBeUndefined();
  });
});

describe('weights', () => {
  it('reads totals in the system most items were weighed in', () => {
    expect(packUnitSystem(pack)).toBe('metric');
    const imperial = {
      categories: [
        {
          name: null,
          totalGrams: 0,
          items: [item({ weightUnit: 'oz' }), item({ weightUnit: 'lb' })],
        },
      ],
    };
    expect(packUnitSystem(imperial)).toBe('imperial');
  });

  it('formats grams in sensible units', () => {
    expect(formatGrams({ grams: 850.4, system: 'metric' })).toBe('850 g');
    expect(formatGrams({ grams: 5600, system: 'metric' })).toBe('5.6 kg');
    expect(formatGrams({ grams: 340, system: 'imperial' })).toBe('12 oz');
    expect(formatGrams({ grams: 1927.77, system: 'imperial' })).toBe('4.25 lb');
  });

  it('shows an item weight as entered, with its quantity', () => {
    expect(formatItemWeight(item())).toBe('1.2 kg');
    expect(formatItemWeight(item({ weight: 50, weightUnit: 'g', quantity: 3 }))).toBe('3 × 50 g');
  });
});

describe('sharedPackMetaTags', () => {
  it('previews the pack by name and description', () => {
    const tags = sharedPackMetaTags(pack);
    expect(metaContent(tags, 'og:title')).toBe('JMT thru-hike');
    expect(metaContent(tags, 'og:description')).toBe('Two weeks in the Sierra.');
    expect(metaContent(tags, 'og:url')).toBe(`https://packratai.com/packs/${ID}`);
    expect(metaContent(tags, 'twitter:card')).toBe('summary');
  });

  it('describes the contents when the pack has no description', () => {
    expect(sharedPackDescription({ ...pack, description: null })).toBe(
      'A packing list on PackRat: 2 items, 1.7 kg in total.',
    );
  });
});

describe('worker for /packs/*', () => {
  type Handler = { element: (el: { append: (content: string) => void }) => void };
  const selectors: string[] = [];
  const appended: string[] = [];

  class FakeRewriter {
    on(selector: string, handler: Handler) {
      selectors.push(selector);
      if (selector === 'body') handler.element({ append: (content) => appended.push(content) });
      return this;
    }
    transform(response: Response) {
      return response;
    }
  }

  let assetsFetch: ReturnType<typeof vi.fn<(request: Request) => Promise<Response>>>;
  let apiFetch: ReturnType<typeof vi.fn<typeof fetch>>;
  let env: Env;

  beforeEach(() => {
    selectors.length = 0;
    appended.length = 0;
    vi.stubGlobal('HTMLRewriter', FakeRewriter);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    assetsFetch = vi.fn(
      async (_request: Request) => new Response('<html><head></head><body></body></html>'),
    );
    apiFetch = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', apiFetch);
    env = { ASSETS: { fetch: assetsFetch }, PACKRAT_API_URL: 'https://api.example.com' };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('serves the /packs shell with the pack tags and embeds the pack for the page', async () => {
    apiFetch.mockResolvedValue(Response.json(pack));
    const response = await worker.fetch(new Request(`https://packratai.com/packs/${ID}`), env);

    expect(response.status).toBe(200);
    expect(new URL(assetsFetch.mock.calls[0]?.[0].url ?? '').pathname).toBe('/packs');
    expect(apiFetch.mock.calls[0]?.[0]).toBe(`https://api.example.com/api/packs/public/${ID}`);
    expect(selectors).toEqual(expect.arrayContaining(['meta[property^="og:"]', 'title', 'head']));
    expect(appended[0]).toContain('id="shared-pack-data"');
    expect(appended[0]).toContain('"status":"ok","pack":{');
  });

  it('returns 404 for a private or deleted pack', async () => {
    apiFetch.mockResolvedValue(Response.json({ error: 'Pack not found' }, { status: 404 }));
    const response = await worker.fetch(new Request(`https://packratai.com/packs/${ID}`), env);
    expect(response.status).toBe(404);
    expect(selectors).not.toContain('meta[property^="og:"]');
    expect(appended[0]).toContain('{"status":"not-found"}');
  });

  it('returns 404 without calling the API for a malformed id', async () => {
    const response = await worker.fetch(new Request('https://packratai.com/packs/a/b'), env);
    expect(response.status).toBe(404);
    expect(apiFetch).toHaveBeenCalledTimes(0);
  });

  it('returns 503 when the API answers with something that is not a pack', async () => {
    apiFetch.mockResolvedValue(Response.json({ id: ID }));
    const response = await worker.fetch(new Request(`https://packratai.com/packs/${ID}`), env);
    expect(response.status).toBe(503);
  });

  it('is mounted as a Pages Function that calls the production API by default', async () => {
    apiFetch.mockResolvedValue(new Response('', { status: 404 }));
    await onRequest({
      request: new Request(`https://packratai.com/packs/${ID}`),
      env: { ASSETS: env.ASSETS },
    });
    expect(apiFetch).toHaveBeenCalledWith(
      `https://packrat-api.orange-frost-d665.workers.dev/api/packs/public/${ID}`,
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
  });
});

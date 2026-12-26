import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packInviteAppUrl, parseInviteToken } from '../lib/pack-invite';
import worker, { type Env } from '../worker/index';

describe('parseInviteToken', () => {
  it('reads the token from an invite path', () => {
    expect(parseInviteToken('/packs/join/abc_DEF-123')).toBe('abc_DEF-123');
    expect(parseInviteToken('/packs/join/abc/')).toBe('abc');
  });

  it('rejects anything that is not one well-formed token', () => {
    expect(parseInviteToken('/packs/join/')).toBeNull();
    expect(parseInviteToken('/packs/join/a/b')).toBeNull();
    expect(parseInviteToken('/packs/join/a%20b')).toBeNull();
    expect(parseInviteToken(`/packs/join/${'a'.repeat(129)}`)).toBeNull();
  });
});

describe('packInviteAppUrl', () => {
  it('opens the invite route in the app', () => {
    expect(packInviteAppUrl('tok')).toBe('packrat://packs/join/tok');
  });
});

describe('worker for /packs/join/*', () => {
  const titles: string[] = [];

  class FakeRewriter {
    on(
      selector: string,
      handler: { element: (el: { setInnerContent: (c: string) => void }) => void },
    ) {
      if (selector === 'title')
        handler.element({ setInnerContent: (content) => titles.push(content) });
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
    titles.length = 0;
    vi.stubGlobal('HTMLRewriter', FakeRewriter);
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

  it('serves the invite page, not the shared-pack page, without calling the API', async () => {
    const response = await worker.fetch(
      new Request('https://packratai.com/packs/join/tok123'),
      env,
    );
    expect(response.status).toBe(200);
    expect(new URL(assetsFetch.mock.calls[0]?.[0].url ?? '').pathname).toBe('/packs/join');
    expect(titles).toEqual(['Pack invite | PackRat']);
    expect(apiFetch).toHaveBeenCalledTimes(0);
  });

  it('returns 404 for a malformed invite path', async () => {
    const response = await worker.fetch(new Request('https://packratai.com/packs/join/a/b'), env);
    expect(response.status).toBe(404);
    expect(apiFetch).toHaveBeenCalledTimes(0);
  });

  it('passes a failed shell fetch through', async () => {
    assetsFetch.mockResolvedValue(new Response('missing', { status: 404 }));
    const response = await worker.fetch(new Request('https://packratai.com/packs/join/tok'), env);
    expect(response.status).toBe(404);
    expect(titles).toEqual([]);
  });
});

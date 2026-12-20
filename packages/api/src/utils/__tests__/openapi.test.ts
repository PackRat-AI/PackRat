import { packratOpenApi } from '@packrat/api/utils/openapi';
import { Elysia } from 'elysia';
import { describe, expect, it } from 'vitest';

type OpenApiDoc = {
  info: {
    contact?: {
      name?: string;
      email?: string;
      url?: string;
    };
  };
  servers?: Array<{
    url: string;
    description?: string;
  }>;
};

describe('packratOpenApi', () => {
  it('serves PackRat-owned production/staging servers and contact metadata on /doc', async () => {
    const app = new Elysia().use(packratOpenApi).get('/health', () => ({ status: 'ok' as const }));

    const res = await app.handle(new Request('http://localhost/doc'));
    expect(res.status).toBe(200);

    const spec = (await res.json()) as OpenApiDoc;

    expect(spec.servers?.[0]).toEqual({
      url: 'https://api.packratai.com',
      description: 'Production server',
    });

    const serverUrls = (spec.servers ?? []).map((server) => server.url);
    expect(serverUrls).toContain('https://api-dev.packratai.com');
    expect(serverUrls).toContain('http://localhost:8787');

    for (const url of serverUrls) {
      if (url.startsWith('https://')) {
        const hostname = new URL(url).hostname;
        expect(
          hostname === 'packratai.com' ||
            hostname.endsWith('.packratai.com') ||
            hostname === 'packrat.world' ||
            hostname.endsWith('.packrat.world'),
        ).toBe(true);
      }
    }

    expect(spec.info.contact).toEqual({
      name: 'PackRat Support',
      email: 'support@packratai.com',
      url: 'https://packratai.com',
    });
  });
});

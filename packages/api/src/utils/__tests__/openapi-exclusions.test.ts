import { routes } from '@packrat/api/routes';
import { isExcludedOpenApiPath, packratOpenApi } from '@packrat/api/utils/openapi';
import { Elysia } from 'elysia';
import { describe, expect, it } from 'vitest';

type OpenApiSpec = {
  openapi: string;
  paths: Record<string, unknown>;
  tags?: Array<{ name: string }>;
};

describe('isExcludedOpenApiPath', () => {
  it.each([
    '/api/admin',
    '/api/admin/stats',
    '/api/admin/users/{id}/hard',
    '/api/catalog/etl',
    '/api/catalog/etl/status',
    '/api/catalog/backfill-embeddings',
    '/api/catalog/foo/backfill',
  ])('excludes %s', (path) => {
    expect(isExcludedOpenApiPath(path)).toBe(true);
  });

  it.each(['/api/packs/', '/api/catalog/search', '/api/trips/'])('keeps %s', (path) => {
    expect(isExcludedOpenApiPath(path)).toBe(false);
  });
});

describe('packratOpenApi route exclusions', () => {
  it('excludes admin, ETL, and backfill paths from /doc and /scalar', async () => {
    const app = new Elysia()
      .use(packratOpenApi)
      .get('/health', () => ({ status: 'ok' as const }))
      .use(routes);

    const docRes = await app.handle(new Request('http://localhost/doc'));
    expect(docRes.status).toBe(200);
    expect(docRes.headers.get('content-type') ?? '').toContain('application/json');

    const spec = (await docRes.json()) as OpenApiSpec;
    expect(spec.openapi).toBe('3.1.0');

    const paths = Object.keys(spec.paths);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths).toContain('/api/packs/');
    expect(paths).toContain('/api/trips/');

    const leaked = paths.filter(
      (path) =>
        /^\/api\/admin(\/|$)/.test(path) ||
        /^\/api\/catalog\/etl(\/|$)/.test(path) ||
        /backfill/i.test(path),
    );
    expect(leaked).toEqual([]);

    const tagNames = (spec.tags ?? []).map((tag) => tag.name);
    expect(tagNames).not.toContain('Admin');

    const scalarRes = await app.handle(new Request('http://localhost/scalar'));
    expect(scalarRes.status).toBe(200);
    const scalarHtml = await scalarRes.text();
    expect(scalarHtml).not.toContain('/api/admin');
  });
});

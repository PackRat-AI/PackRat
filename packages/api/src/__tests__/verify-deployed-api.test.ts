import { describe, expect, it } from 'vitest';
import { type FetchLike, runDeployedApiChecks } from '../../scripts/verify-deployed-api';

function buildDummyPaths(extra: Record<string, unknown> = {}) {
  const paths: Record<string, unknown> = {
    '/health': { get: {} },
    '/api/packs/': { get: {}, post: {} },
    '/api/trips/': { get: {}, post: {} },
    '/api/catalog/': { get: {} },
  };
  for (let i = 0; i < 100; i++) {
    paths[`/api/public/route-${i}`] = { get: {} };
  }
  return { ...paths, ...extra };
}

type FakeServerOverrides = {
  healthStatus?: number;
  docPaths?: Record<string, unknown>;
  docServerUrl?: string;
  docContactEmail?: string;
  docContactUrl?: string;
  unauthPostPacksStatus?: number;
  echoEvilCors?: boolean;
};

function createFakeFetch(overrides: FakeServerOverrides = {}): FetchLike {
  let signedOut = false;
  let deletedPack = false;
  const createdPacks = new Set<string>();

  return async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    const method = init?.method ?? 'GET';
    const headers = new Request(url.toString(), init).headers;
    const origin = headers.get('Origin');
    const auth = headers.get('Authorization');

    if (method === 'OPTIONS') {
      const resHeaders = new Headers();
      if (origin === 'https://app.packratai.com' || (overrides.echoEvilCors && origin)) {
        resHeaders.set('access-control-allow-origin', origin);
        resHeaders.set('access-control-allow-credentials', 'true');
      }
      return new Response(null, { status: 204, headers: resHeaders });
    }

    if (url.pathname === '/') {
      return new Response('PackRat API is running!', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }

    if (url.pathname === '/health') {
      return Response.json(
        { status: 'ok' },
        {
          status: overrides.healthStatus ?? 200,
          headers: { 'x-request-id': 'req-health-1' },
        },
      );
    }

    if (url.pathname === '/doc') {
      return Response.json({
        openapi: '3.1.0',
        info: {
          title: 'PackRat API',
          contact: {
            name: 'PackRat Support',
            email: overrides.docContactEmail ?? 'support@packratai.com',
            url: overrides.docContactUrl ?? 'https://packratai.com',
          },
        },
        servers: [{ url: overrides.docServerUrl ?? 'https://api.packratai.com' }],
        paths: overrides.docPaths ?? buildDummyPaths(),
      });
    }

    if (url.pathname === '/scalar') {
      return new Response('<html><head><title>PackRat API</title></head></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }

    if (
      url.pathname === '/.well-known/oauth-authorization-server' ||
      url.pathname === '/.well-known/openid-configuration'
    ) {
      return Response.json({
        issuer: `${url.origin}/api/auth`,
        scopes_supported: ['openid', 'mcp:read', 'mcp:write'],
      });
    }

    if (url.pathname === '/api/auth/ok') return Response.json({ ok: true });
    if (url.pathname === '/api/auth/get-session') return Response.json(null);
    if (url.pathname === '/api/auth/sign-in') {
      return new Response('<html>Sign in</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }

    if (url.pathname === '/api/feature-flags') {
      return Response.json({ enableOAuth: true, enableTrips: true });
    }
    if (url.pathname === '/api/feature-access') {
      return Response.json([{ key: 'trips', label: 'Trips', description: 'Trip planning' }]);
    }

    if (url.pathname === '/api/admin/stats' || url.pathname === '/api/admin/login') {
      return new Response(null, { status: 302, headers: { Location: 'https://access.example' } });
    }

    if (url.pathname === '/api/auth/sign-in/email' && method === 'POST') {
      const resHeaders = new Headers();
      if (origin === 'https://app.packratai.com') {
        resHeaders.set('access-control-expose-headers', 'set-auth-token');
      }
      if (origin === 'https://evil.example.com') {
        return Response.json({ code: 'INVALID_ORIGIN' }, { status: 403, headers: resHeaders });
      }
      const rawBody = typeof init?.body === 'string' ? init.body : '';
      if (rawBody === '{bad') {
        return Response.json({ code: 'BAD_REQUEST' }, { status: 400, headers: resHeaders });
      }
      const parsed = JSON.parse(rawBody) as { email?: string };
      if (parsed.email === 'e2e@packratai.com') {
        resHeaders.set('set-auth-token', 'valid-token');
        return Response.json(
          { user: { email: 'e2e@packratai.com' }, token: 'valid-token' },
          { status: 200, headers: resHeaders },
        );
      }
      return Response.json(
        { code: 'INVALID_EMAIL_OR_PASSWORD' },
        { status: 401, headers: resHeaders },
      );
    }

    if (url.pathname === '/api/auth/sign-out' && method === 'POST') {
      signedOut = true;
      return Response.json({ success: true });
    }

    if (url.pathname === '/nope' || url.pathname === '/api' || url.pathname === '/api/nope') {
      return Response.json({ error: 'Not found', requestId: 'req-404' }, { status: 404 });
    }
    if (
      url.pathname === '/api/feed/public/doesnotexist' ||
      url.pathname === '/api/safety/invalidtoken'
    ) {
      return Response.json({ error: 'Validation failed', requestId: 'req-400' }, { status: 400 });
    }

    const isAuthed = auth === 'Bearer valid-token' && !signedOut;
    if (!isAuthed) {
      if (url.pathname === '/api/packs/' && method === 'POST' && overrides.unauthPostPacksStatus) {
        return Response.json(
          { error: 'Validation failed' },
          { status: overrides.unauthPostPacksStatus },
        );
      }
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (url.pathname === '/api/user/profile') {
      return Response.json({ email: 'e2e@packratai.com' });
    }
    if (url.pathname === '/api/packs/' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as { id: string };
      createdPacks.add(body.id);
      return Response.json({ id: body.id });
    }
    if (
      url.pathname.startsWith('/api/packs/') &&
      url.pathname.endsWith('/items') &&
      method === 'POST'
    ) {
      return Response.json({ id: 'item-1', name: 'QA Headlamp' });
    }
    if (url.pathname.startsWith('/api/packs/items/') && method === 'DELETE') {
      return Response.json({ success: true });
    }
    if (url.pathname.startsWith('/api/packs/') && method === 'DELETE') {
      deletedPack = true;
      return Response.json({ success: true });
    }
    if (url.pathname.startsWith('/api/packs/') && method === 'GET') {
      if (deletedPack) return Response.json({ error: 'Not found' }, { status: 404 });
      return Response.json({ id: [...createdPacks][0], items: [{ name: 'QA Headlamp' }] });
    }

    return Response.json({ error: 'Not found', requestId: 'req-default' }, { status: 404 });
  };
}

describe('runDeployedApiChecks', () => {
  it('passes all read-only A1-A6 and A8-A9 checks against a healthy API', async () => {
    const summary = await runDeployedApiChecks({
      baseUrl: 'https://api.packratai.com',
      fetchImpl: createFakeFetch(),
      now: () => 100,
    });

    expect(summary.failed).toEqual([]);
    expect(summary.passed.length).toBeGreaterThanOrEqual(35);
    expect(summary.healthP95Ms).toBe(0);
  });

  it('passes signed-in A7 pack CRUD and sign-out checks when credentials are provided', async () => {
    const summary = await runDeployedApiChecks({
      baseUrl: 'https://api.packratai.com',
      email: 'e2e@packratai.com',
      password: 'secret',
      fetchImpl: createFakeFetch(),
      now: () => 100,
    });

    expect(summary.failed).toEqual([]);
    expect(summary.passed.map((c) => c.name)).toContain(
      'A7. Signed-in happy path (sign-in, profile, pack CRUD, sign-out)',
    );
  });

  it('flags 5xx responses, leaked OpenAPI paths, wrong OpenAPI domain, 400-before-401, evil CORS, and slow health p95', async () => {
    let clock = 0;
    const slowSummary = await runDeployedApiChecks({
      baseUrl: 'https://api.packratai.com',
      fetchImpl: createFakeFetch({
        healthStatus: 500,
        docPaths: buildDummyPaths({
          '/api/admin/stats': {},
          '/api/catalog/backfill-embeddings': {},
        }),
        docServerUrl: 'https://api.packrat.app',
        docContactEmail: 'support@packrat.app',
        docContactUrl: 'https://packrat.app',
        unauthPostPacksStatus: 400,
        echoEvilCors: true,
      }),
      now: () => {
        clock += 2000;
        return clock;
      },
      healthP95BudgetMs: 1500,
    });

    const failedNames = slowSummary.failed.map((c) => c.name);
    expect(failedNames).toContain(
      'A1. GET /health returns ok JSON, x-request-id, and meets p95 budget',
    );
    expect(failedNames).toContain(
      'A2. GET /doc exposes valid public OpenAPI without admin/ETL/backfill leaks',
    );
    expect(failedNames).toContain('A5. POST /api/packs/ unauthenticated with {} returns 401');
    expect(failedNames).toContain('A9. OPTIONS /api/packs rejects https://evil.example.com');
  });
});

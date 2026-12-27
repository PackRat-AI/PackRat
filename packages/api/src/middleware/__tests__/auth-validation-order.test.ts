import { getAuth } from '@packrat/api/auth';
import { getLocalE2EUserFromRequest } from '@packrat/api/auth/local-e2e';
import { resolveMcpBearerUser } from '@packrat/api/auth/mcp-token';
import { adminAuthPlugin, apiKeyAuthPlugin } from '@packrat/api/middleware/auth';
import { feedRoutes } from '@packrat/api/routes/feed';
import { packsRoutes } from '@packrat/api/routes/packs';
import { emergencyContactsRoutes } from '@packrat/api/routes/safetyCheckIn';
import { tripsRoutes } from '@packrat/api/routes/trips';
import { userRoutes } from '@packrat/api/routes/user';
import { isValidApiKey } from '@packrat/api/utils/auth';
import { getEnv } from '@packrat/api/utils/env-validation';
import { safeJsonStringify } from '@packrat/utils';
import { Elysia } from 'elysia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('@packrat/api/auth', () => ({
  getAuth: vi.fn(),
}));

vi.mock('@packrat/api/auth/mcp-token', () => ({
  resolveMcpBearerUser: vi.fn(),
}));

vi.mock('@packrat/api/auth/local-e2e', () => ({
  getLocalE2EUserFromRequest: vi.fn(),
}));

vi.mock('@packrat/api/utils/env-validation', () => ({
  getEnv: vi.fn(),
}));

vi.mock('@packrat/api/utils/auth', () => ({
  isValidApiKey: vi.fn(),
}));

const mockGetSession = vi.fn();

function createTestApp() {
  return new Elysia({ prefix: '/api' })
    .onError(({ code, request }) => {
      const requestId = request?.headers.get('cf-ray') ?? 'test-request-id';
      const headers = { 'Content-Type': 'application/json', 'X-Request-Id': requestId };
      if (code === 'VALIDATION' || code === 'PARSE') {
        return new Response(safeJsonStringify({ error: 'Validation failed', requestId }), {
          status: 400,
          headers,
        });
      }
      if (code === 'NOT_FOUND') {
        return new Response(safeJsonStringify({ error: 'Not found', requestId }), {
          status: 404,
          headers,
        });
      }
      return new Response(safeJsonStringify({ error: 'Internal server error', requestId }), {
        status: 500,
        headers,
      });
    })
    .use(packsRoutes)
    .use(tripsRoutes)
    .use(feedRoutes)
    .use(emergencyContactsRoutes)
    .use(userRoutes);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getEnv).mockReturnValue({ ENVIRONMENT: 'test' } as never);
  vi.mocked(getLocalE2EUserFromRequest).mockResolvedValue(undefined);
  vi.mocked(getAuth).mockResolvedValue({ api: { getSession: mockGetSession } } as never);
  mockGetSession.mockResolvedValue(null);
  vi.mocked(resolveMcpBearerUser).mockResolvedValue(null);
  vi.mocked(isValidApiKey).mockReturnValue(false);
});

describe('auth runs before body validation on protected write routes', () => {
  const unauthenticatedWriteRoutes: Array<{
    method: 'POST' | 'PUT' | 'PATCH';
    path: string;
    body: Record<string, unknown>;
  }> = [
    { method: 'POST', path: '/api/packs/', body: {} },
    { method: 'POST', path: '/api/trips/', body: {} },
    { method: 'POST', path: '/api/feed/', body: {} },
    { method: 'POST', path: '/api/emergency-contacts/', body: {} },
    { method: 'PUT', path: '/api/user/profile', body: { email: 'not-an-email' } },
    { method: 'PATCH', path: '/api/user/preferences', body: {} },
  ];

  it.each(
    unauthenticatedWriteRoutes,
  )('returns 401 Unauthorized (not 400 Validation failed) for unauthenticated $method $path', async ({
    method,
    path,
    body,
  }) => {
    const app = createTestApp();
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 401 Unauthorized for POST /api/packs/ with no body and no Content-Type', async () => {
    const app = createTestApp();
    const res = await app.handle(
      new Request('http://localhost/api/packs/', {
        method: 'POST',
      }),
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it.each(
    unauthenticatedWriteRoutes,
  )('returns 401 Unauthorized for invalid bearer token on $method $path', async ({
    method,
    path,
    body,
  }) => {
    const app = createTestApp();
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer invalid',
        },
        body: JSON.stringify(body),
      }),
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it.each([
    '/api/packs/',
    '/api/trips/',
    '/api/feed/',
    '/api/emergency-contacts/',
  ])('still returns 400 Validation failed for authenticated POST %s with {}', async (path) => {
    mockGetSession.mockResolvedValue({
      user: {
        id: 'user-1',
        email: 'user@packratai.com',
        name: 'Test User',
        role: 'USER',
      },
    });

    const app = createTestApp();
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-token',
        },
        body: '{}',
      }),
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'Validation failed' });
  });
});

describe('adminAuthPlugin and apiKeyAuthPlugin run before body validation', () => {
  it('enforces isAdmin auth before validating body schema', async () => {
    const app = new Elysia()
      .onError(({ code }) => {
        if (code === 'VALIDATION' || code === 'PARSE') {
          return new Response(JSON.stringify({ error: 'Validation failed' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });
      })
      .use(adminAuthPlugin)
      .post('/admin-write', ({ user }) => ({ userId: user.userId }), {
        isAdmin: true,
        body: z.object({ name: z.string().min(1) }),
      });

    const unauthRes = await app.handle(
      new Request('http://localhost/admin-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    );
    expect(unauthRes.status).toBe(401);
    expect(await unauthRes.json()).toEqual({ error: 'Unauthorized' });

    mockGetSession.mockResolvedValueOnce({
      user: { id: 'u1', email: 'u1@packratai.com', name: 'Regular', role: 'USER' },
    });
    const nonAdminRes = await app.handle(
      new Request('http://localhost/admin-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-token' },
        body: '{}',
      }),
    );
    expect(nonAdminRes.status).toBe(403);
    expect(await nonAdminRes.json()).toEqual({ error: 'Forbidden' });

    mockGetSession.mockResolvedValueOnce({
      user: { id: 'a1', email: 'admin@packratai.com', name: 'Admin', role: 'ADMIN' },
    });
    const adminInvalidBodyRes = await app.handle(
      new Request('http://localhost/admin-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
        body: '{}',
      }),
    );
    expect(adminInvalidBodyRes.status).toBe(400);
    expect(await adminInvalidBodyRes.json()).toEqual({ error: 'Validation failed' });
  });

  it('enforces isValidApiKey auth before validating body schema', async () => {
    const app = new Elysia()
      .onError(({ code }) => {
        if (code === 'VALIDATION' || code === 'PARSE') {
          return new Response(JSON.stringify({ error: 'Validation failed' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });
      })
      .use(apiKeyAuthPlugin)
      .post('/key-write', () => ({ ok: true }), {
        isValidApiKey: true,
        body: z.object({ name: z.string().min(1) }),
      });

    const invalidKeyRes = await app.handle(
      new Request('http://localhost/key-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    );
    expect(invalidKeyRes.status).toBe(401);
    expect(await invalidKeyRes.json()).toEqual({ error: 'Unauthorized' });

    vi.mocked(isValidApiKey).mockReturnValueOnce(true);
    const validKeyInvalidBodyRes = await app.handle(
      new Request('http://localhost/key-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': 'secret' },
        body: '{}',
      }),
    );
    expect(validKeyInvalidBodyRes.status).toBe(400);
    expect(await validKeyInvalidBodyRes.json()).toEqual({ error: 'Validation failed' });
  });
});

import { getLocalE2EUserFromRequest } from '@packrat/api/auth/local-e2e';
import { resolveMcpBearerUser } from '@packrat/api/auth/mcp-token';
import { isValidApiKey } from '@packrat/api/utils/auth';
import type { ValidatedEnv } from '@packrat/api/utils/env-validation';
import { getEnv } from '@packrat/api/utils/env-validation';
import { setQueryMetricsUser } from '@packrat/api/utils/queryMetrics';
import { apiAddBreadcrumb, captureApiException, setApiUser } from '@packrat/api/utils/sentry';
import { Elysia, status } from 'elysia';

export type AuthUser = {
  userId: string;
  role: string;
  email: string;
  name: string;
};

type AdminAuthUser = AuthUser & { role: 'ADMIN' };

// Request-scoped caches so `transform` (which runs before body/query/params
// validation) can reject unauthenticated callers with 401/403 while `resolve`
// still supplies the typed `{ user }` / `{ authorized }` context to handlers
// without repeating session lookups.
const resolvedAuthUsers = new WeakMap<Request, AuthUser>();
const resolvedAdminUsers = new WeakMap<Request, AdminAuthUser>();
const resolvedApiKeys = new WeakSet<Request>();

async function loadAuth() {
  const { getAuth } = await import('@packrat/api/auth');
  return getAuth;
}

async function authenticateRequest(request: Request) {
  const env = getEnv() as ValidatedEnv; // safe-cast: Worker env validated at startup; TS can't narrow the return type
  const localUser = await getLocalE2EUserFromRequest(env, request);
  if (localUser) {
    const user: AuthUser = {
      userId: localUser.id,
      role: localUser.role,
      email: localUser.email,
      name: localUser.name,
    };
    setApiUser({ id: user.userId, email: user.email, role: user.role });
    return { user };
  }

  const getAuth = await loadAuth();
  const auth = await getAuth(env);

  let session: Awaited<ReturnType<typeof auth.api.getSession>>;
  try {
    session = await auth.api.getSession({ headers: request.headers });
  } catch (error) {
    captureApiException({
      error: error,
      operation: 'auth.getSession',
      tags: { path: new URL(request.url).pathname },
      extra: { httpStatus: 500, errorCode: 'AUTH_SESSION_UNAVAILABLE' },
    });
    return status(500, { error: 'Authentication service unavailable' });
  }

  if (!session) {
    const mcpUser = await resolveMcpBearerUser({ env, request });
    if (mcpUser) {
      setApiUser({ id: mcpUser.userId, email: mcpUser.email, role: mcpUser.role });
      setQueryMetricsUser(mcpUser.userId);
      return { user: mcpUser };
    }
    apiAddBreadcrumb({
      category: 'auth',
      message: 'Unauthenticated request rejected',
      level: 'warning',
      data: { path: new URL(request.url).pathname, method: request.method },
    });
    return status(401, { error: 'Unauthorized' });
  }

  const user: AuthUser = {
    userId: session.user.id,
    role: (session.user as unknown as { role?: string }).role ?? 'USER',
    email: session.user.email,
    name: session.user.name,
  };

  // Attach user to the Sentry scope for this request so all subsequent
  // captures are automatically associated with the authenticated user.
  setApiUser({ id: user.userId, email: user.email, role: user.role });
  setQueryMetricsUser(user.userId);

  return { user };
}

async function authenticateAdminRequest(request: Request) {
  const env = getEnv() as ValidatedEnv; // safe-cast: Worker env validated at startup; TS can't narrow the return type
  const localUser = await getLocalE2EUserFromRequest(env, request);
  if (localUser) return status(403, { error: 'Forbidden' });

  const getAuth = await loadAuth();
  const auth = await getAuth(env);

  let session: Awaited<ReturnType<typeof auth.api.getSession>>;
  try {
    session = await auth.api.getSession({ headers: request.headers });
  } catch (error) {
    captureApiException({
      error: error,
      operation: 'adminAuth.getSession',
      tags: { path: new URL(request.url).pathname },
      extra: { httpStatus: 500, errorCode: 'AUTH_SESSION_UNAVAILABLE' },
    });
    return status(500, { error: 'Authentication service unavailable' });
  }

  if (!session) {
    const mcpUser = await resolveMcpBearerUser({ env, request, requireAdminScope: true });
    if (mcpUser) {
      setApiUser({ id: mcpUser.userId, email: mcpUser.email, role: mcpUser.role });
      setQueryMetricsUser(mcpUser.userId);
      return { user: { ...mcpUser, role: 'ADMIN' as const } };
    }
    return status(401, { error: 'Unauthorized' });
  }

  const role = (session.user as unknown as { role?: string }).role;
  if (role !== 'ADMIN') {
    apiAddBreadcrumb({
      category: 'auth',
      message: 'Admin access denied',
      level: 'warning',
      data: { userId: session.user.id, role, path: new URL(request.url).pathname },
    });
    return status(403, { error: 'Forbidden' });
  }

  setApiUser({ id: session.user.id, email: session.user.email, role: 'ADMIN' });
  setQueryMetricsUser(session.user.id);

  return {
    user: {
      userId: session.user.id,
      role: 'ADMIN' as const,
      email: session.user.email,
      name: session.user.name,
    },
  };
}

function authenticateApiKeyRequest(request: Request) {
  if (isValidApiKey(request.headers)) return true as const;
  apiAddBreadcrumb({
    category: 'auth',
    message: 'Invalid API key rejected',
    level: 'warning',
    data: { path: new URL(request.url).pathname },
  });
  return status(401, { error: 'Unauthorized' });
}

/**
 * Elysia macro that enforces Better Auth session authentication.
 *
 * Accepts both cookie-based sessions and Bearer token sessions (via the
 * bearer() plugin).  Sets `user` in the request context for downstream routes.
 */
export const authPlugin = new Elysia({ name: 'packrat-auth' }).macro({
  isAuthenticated: {
    transform: async ({ request }: { request: Request }) => {
      if (resolvedAuthUsers.has(request)) return;
      const result = await authenticateRequest(request);
      if ('user' in result) {
        resolvedAuthUsers.set(request, result.user);
        return;
      }
      // safe-cast: Elysia 1.4 compose.js short-circuits on ElysiaCustomStatusResponse from transform before validation, but MacroProperty.transform is typed as VoidHandler
      return result as unknown as undefined;
    },
    resolve: async ({ request }: { request: Request }) => {
      const cached = resolvedAuthUsers.get(request);
      if (cached) return { user: cached };
      const result = await authenticateRequest(request);
      return 'user' in result ? { user: result.user } : result;
    },
  },
});

/**
 * Macro that additionally enforces ADMIN role.
 */
export const adminAuthPlugin = new Elysia({ name: 'packrat-admin-auth' }).macro({
  isAdmin: {
    transform: async ({ request }: { request: Request }) => {
      if (resolvedAdminUsers.has(request)) return;
      const result = await authenticateAdminRequest(request);
      if ('user' in result) {
        resolvedAdminUsers.set(request, result.user);
        return;
      }
      // safe-cast: Elysia 1.4 compose.js short-circuits on ElysiaCustomStatusResponse from transform before validation, but MacroProperty.transform is typed as VoidHandler
      return result as unknown as undefined;
    },
    resolve: async ({ request }: { request: Request }) => {
      const cached = resolvedAdminUsers.get(request);
      if (cached) return { user: cached };
      const result = await authenticateAdminRequest(request);
      return 'user' in result ? { user: result.user } : result;
    },
  },
});

/**
 * Minimal macro accepting only the `X-API-Key` header for cron/admin routes.
 */
export const apiKeyAuthPlugin = new Elysia({ name: 'packrat-api-key-auth' }).macro({
  isValidApiKey: {
    transform: ({ request }: { request: Request }) => {
      if (resolvedApiKeys.has(request)) return;
      const result = authenticateApiKeyRequest(request);
      if (result === true) {
        resolvedApiKeys.add(request);
        return;
      }
      // safe-cast: Elysia 1.4 compose.js short-circuits on ElysiaCustomStatusResponse from transform before validation, but MacroProperty.transform is typed as VoidHandler
      return result as unknown as undefined;
    },
    resolve: ({ request }: { request: Request }) => {
      if (resolvedApiKeys.has(request)) return { authorized: true };
      const result = authenticateApiKeyRequest(request);
      return result === true ? { authorized: true } : result;
    },
  },
});

import { nodeEnv } from '@packrat/env/node';
import { isBoolean, isObject, isString } from '@packrat/guards';
import { safeJsonStringify } from '@packrat/utils';

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type CheckResult = {
  name: string;
  ok: boolean;
  detail?: string;
};

export type DeployedApiCheckOptions = {
  baseUrl: string;
  email?: string;
  password?: string;
  fetchImpl?: FetchLike;
  now?: () => number;
  healthSamples?: number;
  healthP95BudgetMs?: number;
};

export type DeployedApiCheckSummary = {
  passed: CheckResult[];
  failed: CheckResult[];
  healthP95Ms: number;
};

const DEFAULT_BASE_URL = 'https://api.packratai.com';
const DEFAULT_HEALTH_SAMPLES = 3;
const DEFAULT_HEALTH_P95_BUDGET_MS = 1500;
const ALLOWED_PUBLIC_DOMAINS = ['packratai.com', 'packrat.world'] as const;
const EXCLUDED_OPENAPI_PATTERNS = [
  /^\/api\/admin(\/|$)/,
  /^\/api\/catalog\/etl(\/|$)/,
  /backfill/i,
] as const;

function normalizeBaseUrl(raw: string): string {
  return raw.endsWith('/') ? raw.slice(0, -1) : raw;
}

function isAllowedHostname({
  hostname,
  targetOriginHostname,
}: {
  hostname: string;
  targetOriginHostname: string;
}): boolean {
  if (hostname === targetOriginHostname) return true;
  return ALLOWED_PUBLIC_DOMAINS.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );
}

function computeP95(samples: number[]): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return sorted.at(index) ?? 0;
}

async function parseJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!isObject(value) || Array.isArray(value)) return null;
  // safe-cast: isObject + !Array.isArray narrowed value to a non-null plain object; cast enables property lookup on parsed JSON
  return value as Record<string, unknown>;
}

async function parseJsonObject(response: Response): Promise<Record<string, unknown> | null> {
  return asRecord(await parseJsonSafe(response));
}

class CheckRunner {
  readonly passed: CheckResult[] = [];
  readonly failed: CheckResult[] = [];
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;

  constructor(options: { baseUrl: string; fetchImpl: FetchLike; now: () => number }) {
    this.baseUrl = options.baseUrl;
    this.fetchImpl = options.fetchImpl;
    this.now = options.now;
  }

  async request({
    path,
    init,
  }: {
    path: string;
    init?: RequestInit;
  }): Promise<{ response: Response; elapsedMs: number }> {
    const start = this.now();
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, init);
    const elapsedMs = Math.max(0, this.now() - start);
    if (response.status >= 500) {
      throw new Error(`${init?.method ?? 'GET'} ${path} returned ${response.status} (>= 500)`);
    }
    return { response, elapsedMs };
  }

  async run(name: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
      this.passed.push({ name, ok: true });
    } catch (error) {
      this.failed.push({
        name,
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function assertStatus({
  actual,
  expected,
  label,
}: {
  actual: number;
  expected: number;
  label: string;
}): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected status ${expected}, got ${actual}`);
  }
}

async function checkHealth({
  runner,
  samples,
  p95BudgetMs,
}: {
  runner: CheckRunner;
  samples: number;
  p95BudgetMs: number;
}): Promise<number> {
  const latencies: number[] = [];

  await runner.run('A1. GET / returns plain-text running banner', async () => {
    const { response } = await runner.request({ path: '/' });
    assertStatus({ actual: response.status, expected: 200, label: 'GET /' });
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/plain')) {
      throw new Error(`GET / content-type expected text/plain, got "${contentType}"`);
    }
    const text = await response.text();
    if (text !== 'PackRat API is running!') {
      throw new Error(`GET / body mismatch: "${text}"`);
    }
  });

  await runner.run(
    'A1. GET /health returns ok JSON, x-request-id, and meets p95 budget',
    async () => {
      for (let i = 0; i < samples; i++) {
        const { response, elapsedMs } = await runner.request({ path: '/health' });
        latencies.push(elapsedMs);
        assertStatus({ actual: response.status, expected: 200, label: `GET /health #${i + 1}` });
        const requestId = response.headers.get('x-request-id');
        if (!requestId || !requestId.trim()) {
          throw new Error('GET /health missing x-request-id header');
        }
        const body = await parseJsonObject(response);
        if (!body || body.status !== 'ok') {
          throw new Error(`GET /health unexpected body: ${safeJsonStringify(body)}`);
        }
      }

      const p95 = computeP95(latencies);
      if (p95 >= p95BudgetMs) {
        throw new Error(`GET /health p95 ${p95}ms >= budget ${p95BudgetMs}ms`);
      }
    },
  );

  return computeP95(latencies);
}

async function checkOpenApi({
  runner,
  baseUrl,
}: {
  runner: CheckRunner;
  baseUrl: string;
}): Promise<void> {
  const targetOrigin = new URL(baseUrl);

  await runner.run(
    'A2. GET /doc exposes valid public OpenAPI without admin/ETL/backfill leaks',
    async () => {
      const { response } = await runner.request({ path: '/doc' });
      assertStatus({ actual: response.status, expected: 200, label: 'GET /doc' });
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error(`GET /doc expected JSON content-type, got "${contentType}"`);
      }

      const spec = await parseJsonObject(response);
      if (!spec) throw new Error('GET /doc body is not a JSON object');
      if (spec.openapi !== '3.1.0') {
        throw new Error(`GET /doc openapi expected 3.1.0, got ${String(spec.openapi)}`);
      }
      const info = asRecord(spec.info);
      if (!info || info.title !== 'PackRat API') {
        throw new Error('GET /doc info.title expected "PackRat API"');
      }

      const pathsObj = asRecord(spec.paths);
      if (!pathsObj) throw new Error('GET /doc missing paths object');
      const pathKeys = Object.keys(pathsObj);
      if (pathKeys.length < 100) {
        throw new Error(`GET /doc expected at least 100 paths, got ${pathKeys.length}`);
      }
      for (const requiredPath of ['/api/packs/', '/api/trips/', '/api/catalog/', '/health']) {
        if (!pathKeys.includes(requiredPath)) {
          throw new Error(`GET /doc missing expected path ${requiredPath}`);
        }
      }

      const leaked = pathKeys.filter((p) => EXCLUDED_OPENAPI_PATTERNS.some((re) => re.test(p)));
      if (leaked.length > 0) {
        throw new Error(`GET /doc leaked excluded paths: ${leaked.join(', ')}`);
      }

      if (!Array.isArray(spec.servers) || spec.servers.length === 0) {
        throw new Error('GET /doc missing servers array');
      }
      const firstServer = asRecord(spec.servers.at(0));
      if (!firstServer || !isString(firstServer.url)) {
        throw new Error('GET /doc servers[0].url missing');
      }
      const firstServerHost = new URL(firstServer.url).hostname;
      if (
        !isAllowedHostname({
          hostname: firstServerHost,
          targetOriginHostname: targetOrigin.hostname,
        })
      ) {
        throw new Error(`GET /doc servers[0].url host not PackRat-owned: ${firstServer.url}`);
      }

      const contact = asRecord(info.contact);
      if (!contact) throw new Error('GET /doc missing info.contact');
      const contactUrl = contact.url;
      const contactEmail = contact.email;
      if (
        !isString(contactUrl) ||
        !isAllowedHostname({
          hostname: new URL(contactUrl).hostname,
          targetOriginHostname: targetOrigin.hostname,
        })
      ) {
        throw new Error(`GET /doc info.contact.url not PackRat-owned: ${String(contactUrl)}`);
      }
      const emailDomain = isString(contactEmail) ? (contactEmail.split('@').at(1) ?? '') : '';
      if (
        !emailDomain ||
        !isAllowedHostname({ hostname: emailDomain, targetOriginHostname: targetOrigin.hostname })
      ) {
        throw new Error(`GET /doc info.contact.email not PackRat-owned: ${String(contactEmail)}`);
      }
    },
  );

  await runner.run('A2. GET /scalar returns PackRat API HTML without /api/admin', async () => {
    const { response } = await runner.request({ path: '/scalar' });
    assertStatus({ actual: response.status, expected: 200, label: 'GET /scalar' });
    const html = await response.text();
    if (!html.includes('<title>PackRat API</title>')) {
      throw new Error('GET /scalar missing <title>PackRat API</title>');
    }
    if (html.includes('/api/admin')) {
      throw new Error('GET /scalar HTML leaked /api/admin');
    }
  });
}

async function checkOAuthAndAuthDiscovery({
  runner,
  baseUrl,
}: {
  runner: CheckRunner;
  baseUrl: string;
}): Promise<void> {
  const origin = new URL(baseUrl).origin;
  const expectedIssuer = `${origin}/api/auth`;

  for (const path of [
    '/.well-known/oauth-authorization-server',
    '/.well-known/openid-configuration',
  ]) {
    await runner.run(`A3. GET ${path} returns valid OAuth discovery metadata`, async () => {
      const { response } = await runner.request({ path });
      assertStatus({ actual: response.status, expected: 200, label: `GET ${path}` });
      const body = await parseJsonObject(response);
      if (!body) throw new Error(`GET ${path} body is not an object`);
      if (body.issuer !== expectedIssuer) {
        throw new Error(
          `GET ${path} issuer expected ${expectedIssuer}, got ${String(body.issuer)}`,
        );
      }
      if (!Array.isArray(body.scopes_supported)) {
        throw new Error(`GET ${path} missing scopes_supported array`);
      }
      for (const scope of ['openid', 'mcp:read', 'mcp:write']) {
        if (!body.scopes_supported.includes(scope)) {
          throw new Error(`GET ${path} scopes_supported missing ${scope}`);
        }
      }
    });
  }

  await runner.run('A3. GET /api/auth/ok returns { ok: true }', async () => {
    const { response } = await runner.request({ path: '/api/auth/ok' });
    assertStatus({ actual: response.status, expected: 200, label: 'GET /api/auth/ok' });
    const body = await parseJsonObject(response);
    if (!body || body.ok !== true) {
      throw new Error(`GET /api/auth/ok expected {ok:true}, got ${safeJsonStringify(body)}`);
    }
  });

  await runner.run('A3. GET /api/auth/get-session unauthenticated returns null', async () => {
    const { response } = await runner.request({ path: '/api/auth/get-session' });
    assertStatus({ actual: response.status, expected: 200, label: 'GET /api/auth/get-session' });
    const body = await parseJsonSafe(response);
    if (body !== null) {
      throw new Error(`GET /api/auth/get-session expected null, got ${safeJsonStringify(body)}`);
    }
  });

  await runner.run('A3. GET /api/auth/sign-in returns HTML', async () => {
    const { response } = await runner.request({ path: '/api/auth/sign-in' });
    assertStatus({ actual: response.status, expected: 200, label: 'GET /api/auth/sign-in' });
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html')) {
      throw new Error(`GET /api/auth/sign-in expected text/html, got "${contentType}"`);
    }
  });
}

async function checkPublicEndpoints(runner: CheckRunner): Promise<void> {
  await runner.run('A4. GET /api/feature-flags returns boolean flags', async () => {
    const { response } = await runner.request({ path: '/api/feature-flags' });
    assertStatus({ actual: response.status, expected: 200, label: 'GET /api/feature-flags' });
    const body = await parseJsonObject(response);
    if (!body || !isBoolean(body.enableOAuth) || !isBoolean(body.enableTrips)) {
      throw new Error(`GET /api/feature-flags missing boolean flags: ${safeJsonStringify(body)}`);
    }
  });

  await runner.run('A4. GET /api/feature-access returns key/label/description array', async () => {
    const { response } = await runner.request({ path: '/api/feature-access' });
    assertStatus({ actual: response.status, expected: 200, label: 'GET /api/feature-access' });
    const body = await parseJsonSafe(response);
    if (!Array.isArray(body)) {
      throw new Error('GET /api/feature-access expected array');
    }
    for (const rawItem of body) {
      const item = asRecord(rawItem);
      if (!item || !isString(item.key) || !isString(item.label) || !isString(item.description)) {
        throw new Error(`GET /api/feature-access invalid item: ${safeJsonStringify(rawItem)}`);
      }
    }
  });
}

async function checkAuthGating(runner: CheckRunner): Promise<void> {
  const protectedGets = [
    '/api/packs',
    '/api/trips',
    '/api/catalog',
    '/api/guides',
    '/api/feed',
    '/api/user/profile',
    '/api/weather/search?q=denver',
    '/api/ai/db-schema',
  ];

  for (const path of protectedGets) {
    await runner.run(`A5. GET ${path} unauthenticated returns 401`, async () => {
      const { response } = await runner.request({ path });
      assertStatus({ actual: response.status, expected: 401, label: `GET ${path}` });
      const body = await parseJsonObject(response);
      if (!body || body.error !== 'Unauthorized') {
        throw new Error(
          `GET ${path} expected {error:"Unauthorized"}, got ${safeJsonStringify(body)}`,
        );
      }
    });

    await runner.run(`A5. GET ${path} with invalid bearer returns 401`, async () => {
      const { response } = await runner.request({
        path,
        init: { headers: { Authorization: 'Bearer invalid' } },
      });
      assertStatus({
        actual: response.status,
        expected: 401,
        label: `GET ${path} (invalid bearer)`,
      });
    });
  }

  for (const adminPath of ['/api/admin/stats', '/api/admin/login']) {
    await runner.run(`A5. GET ${adminPath} unauthenticated never returns 200`, async () => {
      const { response } = await runner.request({ path: adminPath, init: { redirect: 'manual' } });
      if (response.status !== 302 && response.status !== 401) {
        throw new Error(`GET ${adminPath} expected 302 or 401, got ${response.status}`);
      }
    });
  }

  for (const writePath of [
    '/api/packs/',
    '/api/trips/',
    '/api/feed/',
    '/api/emergency-contacts/',
  ]) {
    await runner.run(`A5. POST ${writePath} unauthenticated with {} returns 401`, async () => {
      const { response } = await runner.request({
        path: writePath,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        },
      });
      assertStatus({ actual: response.status, expected: 401, label: `POST ${writePath}` });
      const body = await parseJsonObject(response);
      if (!body || body.error !== 'Unauthorized') {
        throw new Error(
          `POST ${writePath} expected {error:"Unauthorized"}, got ${safeJsonStringify(body)}`,
        );
      }
    });

    await runner.run(`A5. POST ${writePath} invalid bearer with {} returns 401`, async () => {
      const { response } = await runner.request({
        path: writePath,
        init: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer invalid',
          },
          body: '{}',
        },
      });
      assertStatus({
        actual: response.status,
        expected: 401,
        label: `POST ${writePath} (invalid bearer)`,
      });
    });
  }
}

async function checkSignInErrors(runner: CheckRunner): Promise<void> {
  await runner.run(
    'A6. Sign-in with nonexistent email returns 401 INVALID_EMAIL_OR_PASSWORD',
    async () => {
      const { response } = await runner.request({
        path: '/api/auth/sign-in/email',
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: safeJsonStringify({
            email: 'qa-nonexistent@example.invalid',
            password: 'wrong-password-123',
          }),
        },
      });
      assertStatus({
        actual: response.status,
        expected: 401,
        label: 'POST /api/auth/sign-in/email',
      });
      const body = await parseJsonObject(response);
      if (!body || body.code !== 'INVALID_EMAIL_OR_PASSWORD') {
        throw new Error(`Expected code INVALID_EMAIL_OR_PASSWORD, got ${safeJsonStringify(body)}`);
      }
    },
  );

  await runner.run('A6. Sign-in with malformed JSON returns 400 BAD_REQUEST', async () => {
    const { response } = await runner.request({
      path: '/api/auth/sign-in/email',
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad',
      },
    });
    assertStatus({
      actual: response.status,
      expected: 400,
      label: 'POST /api/auth/sign-in/email malformed',
    });
    const body = await parseJsonObject(response);
    if (!body || body.code !== 'BAD_REQUEST') {
      throw new Error(`Expected code BAD_REQUEST, got ${safeJsonStringify(body)}`);
    }
  });

  await runner.run('A6. Sign-in from evil origin returns 403 INVALID_ORIGIN', async () => {
    const { response } = await runner.request({
      path: '/api/auth/sign-in/email',
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example.com',
        },
        body: safeJsonStringify({
          email: 'qa-nonexistent@example.invalid',
          password: 'wrong-password-123',
        }),
      },
    });
    assertStatus({
      actual: response.status,
      expected: 403,
      label: 'POST /api/auth/sign-in/email evil origin',
    });
    const body = await parseJsonObject(response);
    if (!body || body.code !== 'INVALID_ORIGIN') {
      throw new Error(`Expected code INVALID_ORIGIN, got ${safeJsonStringify(body)}`);
    }
  });
}

async function checkSignedInHappyPath({
  runner,
  credentials,
}: {
  runner: CheckRunner;
  credentials: { email: string; password: string };
}): Promise<void> {
  await runner.run('A7. Signed-in happy path (sign-in, profile, pack CRUD, sign-out)', async () => {
    const signInRes = await runner.request({
      path: '/api/auth/sign-in/email',
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'packrat://',
        },
        body: safeJsonStringify(credentials),
      },
    });
    assertStatus({ actual: signInRes.response.status, expected: 200, label: 'A7 sign-in' });
    const signInBody = await parseJsonObject(signInRes.response);
    const token =
      signInRes.response.headers.get('set-auth-token') ??
      (signInBody && isString(signInBody.token) ? signInBody.token : null);
    if (!token) throw new Error('A7 sign-in did not return set-auth-token or token');

    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const profileRes = await runner.request({
      path: '/api/user/profile',
      init: { headers: authHeaders },
    });
    assertStatus({
      actual: profileRes.response.status,
      expected: 200,
      label: 'A7 GET /api/user/profile',
    });
    const profileBody = await parseJsonSafe(profileRes.response);
    const serializedProfile = safeJsonStringify(profileBody);
    if (!serializedProfile.toLowerCase().includes(credentials.email.toLowerCase())) {
      throw new Error('A7 profile response did not include authenticated email');
    }

    const nowIso = new Date().toISOString();
    const packId = `qa-pack-${crypto.randomUUID()}`;
    const itemId = `qa-item-${crypto.randomUUID()}`;
    let createdPack = false;
    let createdItem = false;

    try {
      const createPackRes = await runner.request({
        path: '/api/packs/',
        init: {
          method: 'POST',
          headers: authHeaders,
          body: safeJsonStringify({
            id: packId,
            name: 'QA Deployed Smoke Pack',
            category: 'custom',
            localCreatedAt: nowIso,
            localUpdatedAt: nowIso,
          }),
        },
      });
      assertStatus({
        actual: createPackRes.response.status,
        expected: 200,
        label: 'A7 POST /api/packs/',
      });
      createdPack = true;

      const addItemRes = await runner.request({
        path: `/api/packs/${packId}/items`,
        init: {
          method: 'POST',
          headers: authHeaders,
          body: safeJsonStringify({
            id: itemId,
            name: 'QA Headlamp',
            weight: 85,
            weightUnit: 'g',
            quantity: 1,
          }),
        },
      });
      assertStatus({
        actual: addItemRes.response.status,
        expected: 200,
        label: `A7 POST /api/packs/${packId}/items`,
      });
      createdItem = true;

      const getPackRes = await runner.request({
        path: `/api/packs/${packId}`,
        init: { headers: authHeaders },
      });
      assertStatus({
        actual: getPackRes.response.status,
        expected: 200,
        label: `A7 GET /api/packs/${packId}`,
      });
      const getPackBody = await parseJsonSafe(getPackRes.response);
      if (!safeJsonStringify(getPackBody).includes('QA Headlamp')) {
        throw new Error('A7 GET /api/packs/:id did not return created item');
      }
    } finally {
      if (createdItem) {
        await runner.request({
          path: `/api/packs/items/${itemId}`,
          init: {
            method: 'DELETE',
            headers: authHeaders,
          },
        });
      }
      if (createdPack) {
        await runner.request({
          path: `/api/packs/${packId}`,
          init: {
            method: 'DELETE',
            headers: authHeaders,
          },
        });
      }
    }

    const afterDeleteRes = await runner.request({
      path: `/api/packs/${packId}`,
      init: { headers: authHeaders },
    });
    assertStatus({
      actual: afterDeleteRes.response.status,
      expected: 404,
      label: `A7 GET deleted /api/packs/${packId}`,
    });

    const signOutRes = await runner.request({
      path: '/api/auth/sign-out',
      init: {
        method: 'POST',
        headers: authHeaders,
      },
    });
    assertStatus({
      actual: signOutRes.response.status,
      expected: 200,
      label: 'A7 POST /api/auth/sign-out',
    });

    const postSignOutPacks = await runner.request({
      path: '/api/packs',
      init: { headers: authHeaders },
    });
    assertStatus({
      actual: postSignOutPacks.response.status,
      expected: 401,
      label: 'A7 GET /api/packs after sign-out',
    });
  });
}

async function checkErrorsAnd404(runner: CheckRunner): Promise<void> {
  for (const path of ['/nope', '/api', '/api/nope']) {
    await runner.run(`A8. GET ${path} returns 404 JSON`, async () => {
      const { response } = await runner.request({ path });
      assertStatus({ actual: response.status, expected: 404, label: `GET ${path}` });
      const body = await parseJsonObject(response);
      if (!body || body.error !== 'Not found' || !isString(body.requestId)) {
        throw new Error(
          `GET ${path} expected {error:"Not found",requestId}, got ${safeJsonStringify(body)}`,
        );
      }
    });
  }

  for (const path of ['/api/feed/public/doesnotexist', '/api/safety/invalidtoken']) {
    await runner.run(`A8. GET ${path} returns 400 Validation failed`, async () => {
      const { response } = await runner.request({ path });
      assertStatus({ actual: response.status, expected: 400, label: `GET ${path}` });
      const body = await parseJsonObject(response);
      if (!body || body.error !== 'Validation failed') {
        throw new Error(
          `GET ${path} expected {error:"Validation failed"}, got ${safeJsonStringify(body)}`,
        );
      }
    });
  }
}

async function checkCors(runner: CheckRunner): Promise<void> {
  await runner.run('A9. OPTIONS /api/packs allows https://app.packratai.com', async () => {
    const { response } = await runner.request({
      path: '/api/packs',
      init: {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://app.packratai.com',
          'Access-Control-Request-Method': 'GET',
        },
      },
    });
    assertStatus({
      actual: response.status,
      expected: 204,
      label: 'OPTIONS /api/packs allowed origin',
    });
    const allowOrigin = response.headers.get('access-control-allow-origin');
    const allowCredentials = response.headers.get('access-control-allow-credentials');
    if (allowOrigin !== 'https://app.packratai.com') {
      throw new Error(
        `Expected allow-origin https://app.packratai.com, got "${String(allowOrigin)}"`,
      );
    }
    if (allowCredentials !== 'true') {
      throw new Error(`Expected allow-credentials "true", got "${String(allowCredentials)}"`);
    }
  });

  await runner.run('A9. OPTIONS /api/packs rejects https://evil.example.com', async () => {
    const { response } = await runner.request({
      path: '/api/packs',
      init: {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil.example.com',
          'Access-Control-Request-Method': 'GET',
        },
      },
    });
    const allowOrigin = response.headers.get('access-control-allow-origin');
    if (allowOrigin !== null) {
      throw new Error(`Expected no allow-origin header for evil origin, got "${allowOrigin}"`);
    }
  });

  await runner.run('A9. POST /api/auth/sign-in/email exposes set-auth-token header', async () => {
    const { response } = await runner.request({
      path: '/api/auth/sign-in/email',
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://app.packratai.com',
        },
        body: safeJsonStringify({
          email: 'qa-nonexistent@example.invalid',
          password: 'wrong-password-123',
        }),
      },
    });
    const exposeHeaders = response.headers.get('access-control-expose-headers') ?? '';
    if (!exposeHeaders.toLowerCase().includes('set-auth-token')) {
      throw new Error(
        `Expected access-control-expose-headers to include set-auth-token, got "${exposeHeaders}"`,
      );
    }
  });
}

export async function runDeployedApiChecks(
  options: DeployedApiCheckOptions,
): Promise<DeployedApiCheckSummary> {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => performance.now());
  const runner = new CheckRunner({ baseUrl, fetchImpl, now });

  const healthP95Ms = await checkHealth({
    runner,
    samples: options.healthSamples ?? DEFAULT_HEALTH_SAMPLES,
    p95BudgetMs: options.healthP95BudgetMs ?? DEFAULT_HEALTH_P95_BUDGET_MS,
  });
  await checkOpenApi({ runner, baseUrl });
  await checkOAuthAndAuthDiscovery({ runner, baseUrl });
  await checkPublicEndpoints(runner);
  await checkAuthGating(runner);
  await checkSignInErrors(runner);
  if (options.email && options.password) {
    await checkSignedInHappyPath({
      runner,
      credentials: { email: options.email, password: options.password },
    });
  }
  await checkErrorsAnd404(runner);
  await checkCors(runner);

  return {
    passed: runner.passed,
    failed: runner.failed,
    healthP95Ms,
  };
}

function parseCliArgs(argv: string[]): { baseUrl: string; withAuth: boolean } {
  let baseUrl = nodeEnv.E2E_API_BASE_URL ?? nodeEnv.PACKRAT_API_URL ?? DEFAULT_BASE_URL;
  let withAuth = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv.at(i);
    if (arg === '--base-url') {
      const next = argv.at(i + 1);
      if (next) {
        baseUrl = next;
        i++;
      }
    } else if (arg === '--with-auth') {
      withAuth = true;
    }
  }

  return { baseUrl, withAuth };
}

if (import.meta.main) {
  const { baseUrl, withAuth } = parseCliArgs(process.argv.slice(2));
  const email = withAuth ? (nodeEnv.E2E_TEST_EMAIL ?? nodeEnv.E2E_EMAIL) : undefined;
  const password = withAuth ? (nodeEnv.E2E_TEST_PASSWORD ?? nodeEnv.E2E_PASSWORD) : undefined;

  if (withAuth && (!email || !password)) {
    console.error(
      '--with-auth requires E2E_TEST_EMAIL/E2E_TEST_PASSWORD (or E2E_EMAIL/E2E_PASSWORD)',
    );
    process.exit(1);
  }

  const summary = await runDeployedApiChecks({ baseUrl, email, password });
  console.log(
    `Deployed API QA checks against ${baseUrl}: ${summary.passed.length} passed, ${summary.failed.length} failed (health p95: ${summary.healthP95Ms.toFixed(1)}ms)`,
  );
  for (const failure of summary.failed) {
    console.error(`FAIL ${failure.name}: ${failure.detail ?? 'unknown error'}`);
  }
  if (summary.failed.length > 0) {
    process.exit(1);
  }
}

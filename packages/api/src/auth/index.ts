/**
 * Better Auth configuration for the PackRat API Worker.
 *
 * getAuth(env) is called per-request so each isolate invocation picks up the
 * correct KV binding, credentials, and DB connection.  The result is cached
 * in a Map keyed by NEON_DATABASE_URL so the same instance is reused across
 * requests within the same isolate lifetime.
 */

import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { expo } from '@better-auth/expo';
import { oauthProvider } from '@better-auth/oauth-provider';
import {
  generateAppleClientSecret,
  SESSION_EXPIRES_IN_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
  verifyPasswordCompat,
} from '@packrat/api/auth/auth.helpers';
import {
  DISABLED_EMAIL_OTP_PATHS,
  emailVerificationOtpPlugin,
} from '@packrat/api/auth/emailVerification';
import { createConnection } from '@packrat/api/db';
import type { ValidatedEnv } from '@packrat/api/utils/env-validation';
import * as schema from '@packrat/db/schema';
import { isObject } from '@packrat/guards';
import { safeJsonParse } from '@packrat/utils';
import { type BetterAuthPlugin, betterAuth } from 'better-auth';
import { admin, bearer, jwt } from 'better-auth/plugins';

// ─── MCP OAuth scope catalog (advertised in scopes_supported) ───────────────
// `openid`, `profile`, `email`, `offline_access` are the OIDC standard scopes
// the plugin advertises by default; we include them explicitly so this list
// is the single source of truth for `scopes_supported` in discovery metadata.
// MCP scopes are mapped to tool visibility in packages/mcp/src/scopes.ts.
const MCP_OAUTH_SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'mcp:read',
  'mcp:write',
  'mcp:admin',
] as const;

// RFC 8707 audience — JWT access tokens are bound to this `aud` claim.
// The MCP worker verifies tokens carry exactly this audience; any other
// `resource` parameter results in `invalid_request` (400) from the plugin's
// `checkResource` (enforced against the seeded `oauthResource` rows).
const MCP_AUDIENCE = 'https://mcp.packratai.com/mcp';
// In local dev the MCP worker's `/.well-known/oauth-protected-resource` advertises
// `resource: "http://localhost:8788/mcp"` (via MCP_PUBLIC_URL). Inspector sends that
// back as the `resource` param in the authorize request, so we must accept it here too.
const MCP_AUDIENCE_LOCAL_DEV = 'http://localhost:8788/mcp';
const TRAILING_SLASH_RE = /\/$/;

// ─── Per-isolate auth instance cache ─────────────────────────────────────────
// Stores the in-flight Promise so concurrent requests that arrive before the
// first initialization completes all await the same Promise rather than each
// kicking off a redundant build. Evicted on rejection so the next call retries.
// Keyed by NEON_DATABASE_URL|PACKRAT_API_URL — miniflare creates a new env
// object per request, so a WeakMap never hits; the URL composite key is stable
// within an isolate lifetime and distinguishes different env configurations.
// biome-ignore lint/suspicious/noExplicitAny: Better Auth's generic type parameter is too specific to the exact plugin set — can't use ReturnType<typeof betterAuth> here
const authCache = new Map<string, Promise<any>>();

function getTrustedOrigins(env: ValidatedEnv): string[] {
  const configured = env.BETTER_AUTH_TRUSTED_ORIGINS?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return [
    env.PACKRAT_API_URL,
    ...(configured ?? []),
    'packrat://',
    ...(env.ENVIRONMENT === 'development'
      ? [
          'http://localhost:*',
          'http://localhost:8787',
          'http://localhost:8791',
          'https://*.localhost',
          'https://*.localhost:*',
        ]
      : []),
  ];
}

// biome-ignore lint/suspicious/noExplicitAny: Better Auth instance type is plugin-specific and can't be expressed at declaration time without duplicating the full config signature
export async function getAuth(env: ValidatedEnv): Promise<any> {
  const cacheKey = `${env.NEON_DATABASE_URL}|${env.PACKRAT_API_URL}|${env.BETTER_AUTH_TRUSTED_ORIGINS ?? ''}|${env.ENVIRONMENT}`;
  const cached = authCache.get(cacheKey);
  if (cached) return cached;

  const promise = buildAuth(env).catch((err) => {
    authCache.delete(cacheKey);
    throw err;
  });
  authCache.set(cacheKey, promise);
  return promise;
}

// biome-ignore lint/suspicious/noExplicitAny: Better Auth instance type is plugin-specific and can't be expressed at declaration time without duplicating the full config signature
async function buildAuth(env: ValidatedEnv): Promise<any> {
  const appleClientSecret = await generateAppleClientSecret(env);

  const db = createConnection({ url: env.NEON_DATABASE_URL, useNeonHttp: true });

  // RFC 8707 resource identifiers this AS issues access tokens for. Same list
  // that was `validAudiences` before the 1.7 upgrade — see the `resources`
  // option below for why it is now seeded as rows rather than matched inline.
  const mcpResourceIdentifiers = [MCP_AUDIENCE];
  if (env.PACKRAT_API_URL.startsWith('http://localhost'))
    mcpResourceIdentifiers.push(MCP_AUDIENCE_LOCAL_DEV);
  if (env.PACKRAT_MCP_URL)
    mcpResourceIdentifiers.push(`${env.PACKRAT_MCP_URL.replace(TRAILING_SLASH_RE, '')}/mcp`);

  const auth = betterAuth({
    baseURL: env.PACKRAT_API_URL,
    secret: env.PACKRAT_AUTH_SECRET,

    advanced: {
      // All IDs are UUID-formatted text (matching the DB migration).
      database: {
        generateId: () => crypto.randomUUID(),
      },
      // Trust the X-Forwarded-For header added by Cloudflare.
      ipAddress: {
        ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'],
      },
      // Disable cross-site cookies so the Bearer plugin is the primary
      // session mechanism for mobile/API clients.
      crossSubDomainCookies: { enabled: false },
    },

    session: {
      storeSessionInDatabase: true,
      // 60-day sliding window: any authenticated request more than a day after
      // the last extension pushes expiry out another 60 days.
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
    },

    // Use KV as a fast secondary store for session lookups.
    secondaryStorage: env.AUTH_KV
      ? {
          get: async (key: string) => env.AUTH_KV.get(key),
          // biome-ignore lint/complexity/useMaxParams: Better Auth secondaryStorage.set interface requires 3 params
          set: async (key: string, value: string, ttl?: number) => {
            // KV requires a minimum expirationTtl of 60 seconds.
            await env.AUTH_KV.put(
              key,
              value,
              ttl !== undefined ? { expirationTtl: Math.max(60, ttl) } : undefined,
            );
          },
          delete: async (key: string) => env.AUTH_KV.delete(key),
          // Both methods are new required members of Better Auth 1.7's
          // SecondaryStorage interface.
          getAndDelete: async (key: string) => {
            const value = await env.AUTH_KV.get(key);
            if (value !== null) await env.AUTH_KV.delete(key);
            return value;
          },
          // NOT atomic. Workers KV offers no compare-and-swap or INCR, so this
          // is a read-modify-write and concurrent requests on the same key can
          // interleave and undercount. Better Auth wants this atomic so
          // secondary-storage rate limiting is exact under concurrency; with KV
          // the limit is approximate and can be exceeded by roughly the number
          // of in-flight requests. Accepted because `rateLimit` here is abuse
          // dampening, not a security control — the real controls are auth and
          // per-route authorization. Moving rate limiting to a Durable Object
          // is the fix if it ever needs to be exact.
          increment: async (key: string, ttl: number) => {
            const { value: current, metadata } = await env.AUTH_KV.getWithMetadata<{
              expiresAt?: number;
            }>(key);
            const now = Math.floor(Date.now() / 1000);
            // An existing counter must expire a fixed window after it started,
            // per the interface contract. A KV put replaces the expiration too,
            // so carry the window's end in metadata and re-send it on every
            // put. A counter without one (written before this fix, with no
            // TTL), or whose window has already ended, starts a fresh window.
            const windowEnd = metadata?.expiresAt;
            const continuing = current !== null && windowEnd !== undefined && windowEnd > now;
            const next = (continuing ? Number.parseInt(current, 10) || 0 : 0) + 1;
            const expiresAt = continuing ? windowEnd : now + Math.max(60, ttl);
            await env.AUTH_KV.put(key, String(next), {
              // KV rejects an expiry under 60 seconds away. A relative TTL is
              // measured on KV's clock, so an absolute `now + 60` can't land
              // just short of the minimum after flooring or clock drift.
              expirationTtl: Math.max(60, expiresAt - now),
              metadata: { expiresAt },
            });
            return next;
          },
        }
      : undefined,

    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.users,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        jwks: schema.jwks,
        // OAuth provider (@better-auth/oauth-provider@1.7.x) tables.
        // The plugin auto-registers these models when present, gating its
        // discovery + token + consent endpoints on their availability.
        oauthClient: schema.oauthClient,
        oauthAccessToken: schema.oauthAccessToken,
        oauthRefreshToken: schema.oauthRefreshToken,
        oauthConsent: schema.oauthConsent,
        // Added in 1.7: protected resources became a persisted entity, and
        // private_key_jwt client auth gained a replay cache.
        oauthResource: schema.oauthResource,
        oauthClientResource: schema.oauthClientResource,
        oauthClientAssertion: schema.oauthClientAssertion,
      },
    }),

    // Do NOT set a snake_case `fieldName` here. The Drizzle adapter returns rows
    // keyed by the table's camelCase property names (firstName, lastName, …), and
    // Better Auth's transformOutput looks each value up by `field.fieldName || key`.
    // A `fieldName: 'first_name'` makes it read data['first_name'] — which Drizzle
    // never produces — so the field silently drops out of every session/sign-in
    // response (this is exactly why firstName/lastName/avatarUrl were missing).
    // Omitting fieldName uses the field name, which already matches the Drizzle
    // property; Drizzle owns the snake_case SQL column mapping.
    user: {
      additionalFields: {
        role: { type: 'string', defaultValue: 'USER' },
        firstName: { type: 'string' },
        lastName: { type: 'string' },
        avatarUrl: { type: 'string' },
        // Legacy column from pre-migration auth; Better Auth verifies against
        // account.password, not this. Never accept from clients or echo it back.
        passwordHash: { type: 'string', input: false, returned: false },
      },
    },

    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 8,
      // Email/password accounts must verify their address with an emailed
      // code before they get a session. Apple and Google accounts arrive
      // verified. Accounts made before this was enforced were backfilled to
      // verified (src/db/grandfather-email-verification.ts).
      requireEmailVerification: true,
      password: {
        verify: verifyPasswordCompat,
      },
    },

    // Sign-up and an unverified email sign-in send a six-digit code (the
    // email-OTP plugin supplies the sender), and a correct code signs the
    // user in.
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
    },

    disabledPaths: [...DISABLED_EMAIL_OTP_PATHS],

    socialProviders: {
      google: {
        // iOS native Google Sign-In requests an id token whose `aud` claim is the
        // iOS OAuth client ID, distinct from the web client ID. Google client IDs
        // are bound to a single bundle ID, so the Swift app (a separate Xcode
        // target with its own bundle ID) needs its own client ID too — accept
        // all three audiences.
        clientId: [
          env.GOOGLE_CLIENT_ID,
          env.GOOGLE_IOS_CLIENT_ID,
          env.GOOGLE_IOS_SWIFT_CLIENT_ID,
        ].filter((id): id is string => Boolean(id)),
        clientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
      },
      // Always register Apple when clientId is present so the native id-token
      // flow works even without a valid client-secret JWT (the id-token path
      // verifies against Apple's public JWKS; the secret is only used for the
      // web OAuth redirect flow).
      // audience covers all EAS build variants — Apple puts the bundle ID in
      // the `aud` claim, which differs per variant (.dev, .preview, base) — plus
      // the native Swift app's distinct bundle ID, which is a separate Xcode
      // target and not an EAS build variant of the Expo app.
      ...(env.APPLE_CLIENT_ID
        ? {
            apple: {
              clientId: env.APPLE_CLIENT_ID,
              clientSecret: appleClientSecret ?? 'native-id-token-only',
              appBundleIdentifier: env.APPLE_CLIENT_ID,
              audience: [
                env.APPLE_CLIENT_ID,
                `${env.APPLE_CLIENT_ID}.dev`,
                `${env.APPLE_CLIENT_ID}.preview`,
                ...(env.APPLE_SWIFT_CLIENT_ID ? [env.APPLE_SWIFT_CLIENT_ID] : []),
              ],
            },
          }
        : {}),
    },

    plugins: [
      // Bearer: converts Authorization: Bearer <token> into a session cookie
      // transparently so existing mobile/API clients keep working.
      bearer(),

      // JWT: issues asymmetric JWTs and exposes a JWKS endpoint at
      // /api/auth/jwks for downstream service verification. The OAuth provider
      // plugin reads this plugin's signer to mint JWT access tokens when a
      // client sends `resource` (RFC 8707) — so this config also gates MCP.
      //
      // Private key encryption is disabled — it causes decrypt failures when
      // PACKRAT_AUTH_SECRET rotates or differs across environments.
      //
      // The adapter.getJwks filter skips any rows that were stored in the old
      // encrypted format (where JSON.parse(privateKey) returns a string rather
      // than a JWK object). Better Auth creates a fresh plaintext key when the
      // filtered list is empty, resolving the "JWK must be an object" error that
      // occurs after switching from encrypted to plaintext storage.
      jwt({
        jwks: { disablePrivateKeyEncryption: true },
        adapter: {
          // biome-ignore lint/suspicious/noExplicitAny: Better Auth ctx/key/jwks generics are not expressible here
          getJwks: async (ctx: any) => {
            // biome-ignore lint/suspicious/noExplicitAny: jwks row type from Better Auth is not exported
            const keys: any[] = (await ctx.context.adapter.findMany({ model: 'jwks' })) ?? [];
            // biome-ignore lint/suspicious/noExplicitAny: jwks row type from Better Auth is not exported
            return keys.filter((key: any) => {
              return isObject(safeJsonParse(key.privateKey, { strict: true }));
            });
          },
        },
      }),

      // Admin: role-based user management endpoints.
      // safe-cast: Better Auth 1.6.13's admin plugin return type is narrower than BetterAuthPlugin.
      admin() as unknown as BetterAuthPlugin,

      // Expo: promotes the expo-origin header → Origin so the CSRF check
      // passes for requests from the native app (which can't send a browser
      // Origin header).
      expo(),

      // Six-digit email codes for sign-up verification. See emailVerification.ts.
      emailVerificationOtpPlugin(),

      // OAuth 2.1 Authorization Server for the MCP worker.
      //
      // Configuration rationale (cross-reference: spike findings in
      // docs/mcp/better-auth-oauth-provider-spike-2026-05-25.md):
      //  - `scopes`: declares the MCP scope catalog; advertised under
      //    `scopes_supported` in the AS metadata.
      //  - `resources`: RFC 8707 — `/oauth2/authorize` rejects any `resource`
      //    parameter without a matching enabled `oauthResource` row with 400
      //    invalid_request (1.7 replaced the `validAudiences` array with rows).
      //  - `allowDynamicClientRegistration: true` (+ unauthenticated) so the
      //    Claude connector can self-register; see the security note at the
      //    option below. The pre-registered client seeded by
      //    packages/api/src/db/seed-claude-oauth-client.ts still works and is
      //    kept as the preferred path if DCR is closed again.
      //  - `consentPage`: points at `/oauth/consent` (mounted in the worker
      //    fetch handler in src/index.ts). The consent page server-side
      //    filters `mcp:admin` from non-admin grants and POSTs the reduced
      //    scope to `/oauth2/consent` — the plugin's native scope-reduction
      //    mechanism (customAccessTokenClaims CANNOT reduce scope; see
      //    spike §Q1-Q2).
      //  - `loginPage`: '/api/auth/sign-in' is a static placeholder URL the
      //    plugin redirects to for `prompt=login`. PackRat clients (Claude)
      //    rely on the user being already signed in via Better Auth's web
      //    auth flow before initiating OAuth; this URL is set so the plugin
      //    doesn't throw on missing config — the actual sign-in surface is
      //    the existing Better Auth endpoints, not a custom page.
      //  - `disableJwtPlugin` is intentionally unset: JWT access tokens are
      //    the default — but ONLY issued when the client sends a `resource`
      //    parameter (`isJwtAccessToken = audience && !opts.disableJwtPlugin`,
      //    spike §Q4). Claude.ai sends `resource` per the MCP 2025-11-25
      //    spec. Verified in U9 dev verification.
      oauthProvider({
        scopes: [...MCP_OAUTH_SCOPES],
        // 1.7 replaced the `validAudiences` string allowlist with persisted
        // `oauthResource` rows. These identifiers ARE the RFC 8707 `resource`
        // values Claude sends; the plugin seeds them at init under the default
        // `resourceSeedMode: 'insertOnly'`, so a later admin edit of a row's
        // policy survives every deploy.
        resources: mcpResourceIdentifiers,
        // `enforcePerClientResources` defaults to TRUE in 1.7: a client may
        // only request a resource it is linked to via `oauthClientResource`.
        // PackRat's clients self-register through DCR and never call the admin
        // link endpoint, so without this every freshly registered Claude client
        // would fail /oauth2/token with `invalid_target`. Listing the same
        // identifiers here links them at registration time, preserving the 1.6
        // behaviour where any registered client could target any audience.
        clientRegistrationDefaultResources: mcpResourceIdentifiers,
        // DCR enabled so the Claude connector can self-register instead of
        // requiring Anthropic to pre-provision our static client_id (the
        // "Anthropic-held client credentials" listing path needs a manual
        // coordination step on their side).
        //
        // `allowUnauthenticatedClientRegistration` must ALSO be true: the
        // plugin gates POST /oauth2/register on `session || allowUnauth...`,
        // and Anthropic registers server-to-server with no PackRat session.
        //
        // SECURITY NOTE: this opens client registration to anyone. A hostile
        // registrant can choose its own redirect_uri and client display
        // metadata (name/icon/tos/policy are rendered on our consent screen),
        // which is a phishing vector: a user could be shown a legitimate-looking
        // PackRat consent page and approve a token that is delivered to an
        // attacker-controlled URI. PKCE does not mitigate this, because the
        // attacker IS the registered client. Mitigations that remain in force:
        // per-user consent, audience-bound tokens, and the consent page's
        // server-side filtering of `mcp:admin` for non-admin users — that
        // filter is now load-bearing. Revisit (and prefer the static
        // pre-registered client) once directory listing no longer requires it.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        consentPage: '/oauth/consent',
        loginPage: '/api/auth/sign-in',
      }),
    ],

    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      storage: 'secondary-storage',
    },

    // NOTE: keep in lockstep with `auth.config.ts` (the CLI-facing static
    // config). `https://mcp.packratai.com` is intentionally not trusted here:
    // OAuth lives on api.packrat.world and the MCP worker does not call Better
    // Auth sign-in endpoints directly.
    trustedOrigins: getTrustedOrigins(env),
  });

  return auth;
}

export type Auth = Awaited<ReturnType<typeof getAuth>>;
export type Session = Auth['$Infer']['Session'];

/**
 * Static auth config for the Better Auth CLI (`bunx auth generate`).
 *
 * The real auth instance is created per-request in index.ts because it needs
 * a live Cloudflare Worker env object.  The CLI cannot call that factory, so
 * this file exports a static instance with stub values — enough for the CLI to
 * read the schema and generate migrations without a real DB connection.
 *
 * Usage:
 *   bunx auth generate --config src/auth/auth.config.ts
 */

import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { oauthProvider } from '@better-auth/oauth-provider';
import { neon } from '@neondatabase/serverless';
import {
  SESSION_EXPIRES_IN_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
} from '@packrat/api/auth/auth.helpers';
import { emailVerificationOtpPlugin } from '@packrat/api/auth/emailVerification';
import * as schema from '@packrat/db/schema';
import { type BetterAuthPlugin, betterAuth } from 'better-auth';
import { admin, bearer, jwt } from 'better-auth/plugins';
import { drizzle } from 'drizzle-orm/neon-http';

const db = drizzle(neon('postgresql://stub:stub@stub/stub'), { schema });

export const auth = betterAuth({
  baseURL: 'http://localhost:8787',
  secret: 'cli-stub-secret',

  advanced: {
    database: {
      generateId: () => crypto.randomUUID(),
    },
    ipAddress: {
      ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'],
    },
    crossSubDomainCookies: { enabled: false },
  },

  session: {
    storeSessionInDatabase: true,
    expiresIn: SESSION_EXPIRES_IN_SECONDS,
    updateAge: SESSION_UPDATE_AGE_SECONDS,
  },

  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      user: schema.users,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      jwks: schema.jwks,
      oauthClient: schema.oauthClient,
      oauthAccessToken: schema.oauthAccessToken,
      oauthRefreshToken: schema.oauthRefreshToken,
      oauthConsent: schema.oauthConsent,
    },
  }),

  // Keep in sync with auth/index.ts. No snake_case fieldName — the Drizzle adapter
  // keys rows by camelCase property names, so a fieldName mismatch drops the field
  // from every auth response.
  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'USER' },
      firstName: { type: 'string' },
      lastName: { type: 'string' },
      avatarUrl: { type: 'string' },
      passwordHash: { type: 'string', input: false, returned: false },
    },
  },

  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 8,
    requireEmailVerification: false,
  },

  emailVerification: {
    sendVerificationEmail: async () => {},
  },

  socialProviders: {
    google: {
      clientId: 'stub',
      clientSecret: 'stub',
    },
  },

  plugins: [
    bearer(),
    jwt({ jwks: { disablePrivateKeyEncryption: true } }),
    // safe-cast: Better Auth 1.6.13's admin plugin return type is narrower than BetterAuthPlugin.
    admin() as unknown as BetterAuthPlugin,
    emailVerificationOtpPlugin(),
    // OAuth 2.1 provider — schema-affecting; mirrors index.ts. See the
    // runtime config in src/auth/index.ts for the option rationale.
    oauthProvider({
      scopes: [
        'openid',
        'profile',
        'email',
        'offline_access',
        'mcp:read',
        'mcp:write',
        'mcp:admin',
      ],
      // 1.7: persisted `oauthResource` rows replaced `validAudiences`. Mirrors
      // the runtime list in index.ts (prod identifier only — this config exists
      // purely so the Better Auth CLI can generate schema).
      resources: ['https://mcp.packratai.com/mcp'],
      clientRegistrationDefaultResources: ['https://mcp.packratai.com/mcp'],
      allowDynamicClientRegistration: false,
      allowUnauthenticatedClientRegistration: false,
      consentPage: '/oauth/consent',
      loginPage: '/api/auth/sign-in',
    }),
  ],

  // NOTE: keep in lockstep with `index.ts` (the runtime config). The two
  // lists drift independently — see
  // `docs/solutions/developer-experience/better-auth-cli-cloudflare-worker-factory-2026-05-02.md`
  // and `docs/mcp/runbook.md` § "Better Auth trustedOrigins" for the
  // schema-regen reminder.
  // `https://mcp.packratai.com` removed in U1 of the OAuth provider
  // consolidation refactor — MCP no longer calls Better Auth directly.
  trustedOrigins: ['http://localhost:8787', 'packrat://'],
});

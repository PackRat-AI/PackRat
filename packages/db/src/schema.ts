import type { PackCategory, WeightUnit } from '@packrat/constants';
import { type InferInsertModel, type InferSelectModel, relations, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  vector,
} from 'drizzle-orm/pg-core';
import type { ValidationError } from './validation';

const availabilityEnum = pgEnum('availability', ['in_stock', 'out_of_stock', 'preorder']);

// User table
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').unique().notNull(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  role: text('role').default('USER').notNull(),
  banned: boolean('banned').default(false),
  banReason: text('ban_reason'),
  banExpires: timestamp('ban_expires'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash'),
  preferences: jsonb('preferences').default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Better Auth — session table
export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    impersonatedBy: text('impersonated_by'),
  },
  (table) => [index('session_userId_idx').on(table.userId)],
);

// Better Auth — account table (OAuth + credential provider)
export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    unique('account_provider_account_idx').on(t.providerId, t.accountId),
    index('account_userId_idx').on(t.userId),
  ],
);

// Better Auth — verification table (email/OTP verification tokens)
export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);

// Better Auth — jwks table (asymmetric JWT key pairs for jwt() plugin)
export const jwks = pgTable('jwks', {
  id: text('id').primaryKey(),
  publicKey: text('public_key').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: timestamp('created_at').notNull(),
  // Added by the Better Auth 1.7 jwt plugin — all optional. `expiresAt` drives
  // key rotation; `alg`/`crv` record which algorithm a stored key was minted
  // for, so a key outlives a change to the configured default.
  expiresAt: timestamp('expires_at'),
  alg: text('alg'),
  crv: text('crv'),
});

// ─── @better-auth/oauth-provider tables (OAuth 2.1 + OIDC AS) ────────────────
//
// Added in U1 of the MCP OAuth consolidation refactor
// (docs/plans/2026-05-25-001-refactor-mcp-auth-onto-better-auth-plan.md).
//
// The plugin (`@better-auth/oauth-provider@1.7.x`) auto-registers these seven
// models when present in the drizzle schema map (see packages/api/src/auth/index.ts
// `database.schema`). Column shapes mirror `node_modules/@better-auth/oauth-provider/
// dist/index.mjs` schema declarations — keep this in sync if upgrading the plugin.
//
// Naming: the wire format is RFC 7591 snake_case (e.g. `redirect_uris`); the
// drizzle field names use camelCase (e.g. `redirectUris`); column names use
// snake_case for Postgres convention. The plugin's drizzle-adapter integration
// maps between camelCase fields and the column names declared here.

// OAuth Client (registered relying parties — e.g. Claude, future MCP clients).
// Pre-registered via auth.api.createOAuthClient() seed script
// (packages/api/src/db/seed-claude-oauth-client.ts) since
// `allowDynamicClientRegistration: false`.
export const oauthClient = pgTable(
  'oauthClient',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id').notNull().unique(),
    clientSecret: text('client_secret'),
    // Discovery provenance (1.7). Non-null only for clients created through a
    // registered `clientDiscovery` (e.g. CIMD). PackRat registers via DCR, so
    // this stays null — but the column must exist for the plugin's fail-closed
    // ownership check.
    clientDiscoveryId: text('client_discovery_id'),
    disabled: boolean('disabled').default(false),
    skipConsent: boolean('skip_consent'),
    enableEndSession: boolean('enable_end_session'),
    subjectType: text('subject_type'),
    scopes: jsonb('scopes').$type<string[]>(),
    // Machine-to-machine (`client_credentials`) scope authority (1.7). Stored
    // separately from `scopes` and deny-by-default: NULL and [] both refuse
    // client_credentials issuance. PackRat issues no M2M tokens, so every row
    // is backfilled to [] and left there.
    clientCredentialsScopes: jsonb('client_credentials_scopes').$type<string[]>().default([]),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
    name: text('name'),
    uri: text('uri'),
    icon: text('icon'),
    contacts: jsonb('contacts').$type<string[]>(),
    tos: text('tos'),
    policy: text('policy'),
    softwareId: text('software_id'),
    softwareVersion: text('software_version'),
    softwareStatement: text('software_statement'),
    redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
    postLogoutRedirectUris: jsonb('post_logout_redirect_uris').$type<string[]>(),
    backchannelLogoutUri: text('backchannel_logout_uri'),
    backchannelLogoutSessionRequired: boolean('backchannel_logout_session_required'),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
    // Replaces the removed `public` + `type` columns (1.7). `tokenEndpointAuthMethod`
    // alone decides confidential vs public ('none' = public); applicationType is
    // 'web' | 'native' and is metadata only.
    applicationType: text('application_type'),
    jwks: text('jwks'),
    jwksUri: text('jwks_uri'),
    grantTypes: jsonb('grant_types').$type<string[]>(),
    responseTypes: jsonb('response_types').$type<string[]>(),
    requirePKCE: boolean('require_pkce'),
    dpopBoundAccessTokens: boolean('dpop_bound_access_tokens'),
    referenceId: text('reference_id'),
    metadata: jsonb('metadata'),
  },
  (t) => [index('oauth_client_user_id_idx').on(t.userId)],
);

// OAuth Refresh Token — used for `offline_access` scope; required for
// refresh-token rotation per R2 (the spike caught this missing from the
// original plan; it's NOT optional even though many docs omit it).
export const oauthRefreshToken = pgTable(
  'oauthRefreshToken',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    clientId: text('client_id')
      .references(() => oauthClient.clientId, { onDelete: 'cascade' })
      .notNull(),
    sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    // RFC 8707 resource indicators the token was issued for (1.7) — replaces
    // the plugin-level `validAudiences` allowlist.
    resources: jsonb('resources').$type<string[]>(),
    requestedUserInfoClaims: jsonb('requested_user_info_claims').$type<string[]>(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
    revoked: timestamp('revoked'),
    // Refresh-token rotation replay detection (1.7).
    rotatedAt: timestamp('rotated_at'),
    rotationReplayResponse: jsonb('rotation_replay_response'),
    rotationReplayExpiresAt: timestamp('rotation_replay_expires_at'),
    authTime: timestamp('auth_time'),
    confirmation: jsonb('confirmation'),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
  },
  (t) => [
    index('oauth_refresh_token_client_id_idx').on(t.clientId),
    index('oauth_refresh_token_session_id_idx').on(t.sessionId),
    index('oauth_refresh_token_user_id_idx').on(t.userId),
  ],
);

// OAuth Access Token — opaque-token storage (used when client does NOT send
// `resource` parameter, per spike §Q4). JWT access tokens are NOT stored here
// — they're stateless and validated against the JWKS endpoint on the MCP side.
export const oauthAccessToken = pgTable(
  'oauthAccessToken',
  {
    id: text('id').primaryKey(),
    token: text('token').unique(),
    clientId: text('client_id')
      .references(() => oauthClient.clientId, { onDelete: 'cascade' })
      .notNull(),
    sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: jsonb('resources').$type<string[]>(),
    requestedUserInfoClaims: jsonb('requested_user_info_claims').$type<string[]>(),
    refreshId: text('refresh_id').references(() => oauthRefreshToken.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
    // Back-channel logout / revocation marker (1.7): introspection returns
    // { active: false } once the originating session ends.
    revoked: timestamp('revoked'),
    confirmation: jsonb('confirmation'),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
  },
  (t) => [
    index('oauth_access_token_client_id_idx').on(t.clientId),
    index('oauth_access_token_session_id_idx').on(t.sessionId),
    index('oauth_access_token_user_id_idx').on(t.userId),
    index('oauth_access_token_refresh_id_idx').on(t.refreshId),
  ],
);

// OAuth Consent — record of user's per-client grant. The consentPage handler
// (packages/api/src/auth/consent-page.ts) reads existing rows to determine
// whether to render the consent form or auto-approve.
export const oauthConsent = pgTable(
  'oauthConsent',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .references(() => oauthClient.clientId, { onDelete: 'cascade' })
      .notNull(),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    resources: jsonb('resources').$type<string[]>(),
    requestedUserInfoClaims: jsonb('requested_user_info_claims').$type<string[]>(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [
    index('oauth_consent_client_id_idx').on(t.clientId),
    index('oauth_consent_user_id_idx').on(t.userId),
  ],
);

// OAuth Resource (1.7) — protected resources are now a first-class persisted
// entity instead of the plugin-level `validAudiences` string array. The
// `identifier` IS the RFC 8707 `resource` parameter value a client sends.
// Rows are seeded from the `resources` option at plugin init under
// `resourceSeedMode: 'insertOnly'`, so admin edits are never reverted on deploy.
// NULL policy columns mean "inherit the plugin default at issuance time".
export const oauthResource = pgTable('oauthResource', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull().unique(),
  name: text('name').notNull(),
  accessTokenTtl: integer('access_token_ttl'),
  refreshTokenTtl: integer('refresh_token_ttl'),
  signingAlgorithm: text('signing_algorithm'),
  signingKeyId: text('signing_key_id'),
  allowedScopes: jsonb('allowed_scopes').$type<string[]>(),
  customClaims: jsonb('custom_claims'),
  dpopBoundAccessTokensRequired: boolean('dpop_bound_access_tokens_required').default(false),
  disabled: boolean('disabled').default(false),
  createdAt: timestamp('created_at'),
  updatedAt: timestamp('updated_at'),
  policyVersion: integer('policy_version').default(1),
  metadata: jsonb('metadata'),
});

// OAuth Client ↔ Resource join (1.7) — authoritative only when
// `enforcePerClientResources` is true, which is the plugin default and what we
// run. The composite uniqueness on (client_id, resource_id) is load-bearing:
// the linkage check assumes one row per pair, and the registration endpoint
// converts the resulting UNIQUE violation into an idempotent "alreadyLinked".
export const oauthClientResource = pgTable(
  'oauthClientResource',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .references(() => oauthClient.clientId, { onDelete: 'cascade' })
      .notNull(),
    // References `oauthResource.identifier`, NOT its `id`. The plugin resolves
    // a resource by identifier and writes that identifier straight into this
    // column (see resolveClientRegistrationResources -> adapter.create in
    // @better-auth/oauth-provider). Pointing the FK at `id` makes every DCR
    // registration fail with a 23503 foreign-key violation.
    resourceId: text('resource_id')
      .references(() => oauthResource.identifier, { onDelete: 'cascade' })
      .notNull(),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at'),
  },
  (t) => [
    uniqueIndex('oauth_client_resource_client_resource_idx').on(t.clientId, t.resourceId),
    index('oauth_client_resource_resource_id_idx').on(t.resourceId),
  ],
);

// OAuth Client Assertion (1.7) — replay cache for `private_key_jwt` client
// authentication (the assertion `jti` is the primary key). PackRat's clients
// authenticate with `none` (public + PKCE), so this stays empty; the plugin
// still requires the model to be registered.
export const oauthClientAssertion = pgTable('oauthClientAssertion', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
});

// Packs table
export const packs = pgTable('packs', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  category: text('category').notNull().$type<PackCategory>(),
  userId: text('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  templateId: text('template_id').references(() => packTemplates.id),

  isPublic: boolean('is_public').notNull().default(false),
  image: text('image'),
  tags: jsonb('tags').$type<string[]>(),
  deleted: boolean('deleted').notNull().default(false),
  isAIGenerated: boolean('is_ai_generated').notNull().default(false),
  localCreatedAt: timestamp('local_created_at').notNull(),
  localUpdatedAt: timestamp('local_updated_at').notNull(),
  /**
   * Who made the latest change to the pack or its items. With `updatedAt` it
   * tells shared-pack members what changed last and by whom. Null for changes
   * made before shared packs existed, and once that account is deleted.
   */
  lastChangedByUserId: text('last_changed_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/** What a shared-pack member may do: editors change items, viewers read. */
export const PACK_MEMBER_ROLES = Object.freeze(['editor', 'viewer'] as const);
export type PackMemberRole = (typeof PACK_MEMBER_ROLES)[number];

export const PACK_INVITE_STATUSES = Object.freeze([
  'pending',
  'accepted',
  'declined',
  'cancelled',
] as const);
export type PackInviteStatus = (typeof PACK_INVITE_STATUSES)[number];

/**
 * People a pack is shared with. The owner is never a row here: ownership is
 * `packs.user_id`. See docs/features/shared-packs.md.
 */
export const packMembers = pgTable(
  'pack_members',
  {
    id: text('id').primaryKey(),
    packId: text('pack_id')
      .references(() => packs.id, { onDelete: 'cascade' })
      .notNull(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role', { enum: PACK_MEMBER_ROLES }).notNull(),
    /** When this member last opened the pack; drives the unseen-changes dot. */
    lastViewedAt: timestamp('last_viewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    unique('pack_members_pack_user_unique').on(t.packId, t.userId),
    index('pack_members_user_id_idx').on(t.userId),
  ],
);

/**
 * Invites sent to an email address. `invitedUserId` is set when the address
 * belongs to an account; an address that signs up later still matches by
 * email. `token` is the single-use join link the invite email carries.
 */
export const packInvites = pgTable(
  'pack_invites',
  {
    id: text('id').primaryKey(),
    packId: text('pack_id')
      .references(() => packs.id, { onDelete: 'cascade' })
      .notNull(),
    /** Always lowercased. */
    email: text('email').notNull(),
    invitedUserId: text('invited_user_id').references(() => users.id, { onDelete: 'set null' }),
    role: text('role', { enum: PACK_MEMBER_ROLES }).notNull(),
    invitedByUserId: text('invited_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    token: text('token').notNull().unique(),
    status: text('status', { enum: PACK_INVITE_STATUSES }).notNull().default('pending'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    respondedAt: timestamp('responded_at'),
  },
  (t) => [
    uniqueIndex('pack_invites_pending_pack_email_idx')
      .on(t.packId, t.email)
      .where(sql`${t.status} = 'pending'`),
    index('pack_invites_invited_user_id_idx').on(t.invitedUserId),
    index('pack_invites_email_idx').on(t.email),
  ],
);

/**
 * Per-pack sharing settings, created the first time the owner changes one.
 * A pack with no row has no invite link and editors cannot invite.
 */
export const packSharing = pgTable('pack_sharing', {
  packId: text('pack_id')
    .primaryKey()
    .references(() => packs.id, { onDelete: 'cascade' }),
  /** Null when the invite link is off. Resetting replaces it, so old links stop working. */
  inviteToken: text('invite_token').unique(),
  inviteLinkRole: text('invite_link_role', { enum: PACK_MEMBER_ROLES }).notNull().default('viewer'),
  editorsCanInvite: boolean('editors_can_invite').notNull().default(false),
  /** The owner's own last-opened time; members keep theirs on `pack_members`. */
  ownerLastViewedAt: timestamp('owner_last_viewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Catalog items table
export const catalogItems = pgTable(
  'catalog_items',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    productUrl: text('product_url').notNull(),
    sku: text('sku').unique().notNull(),
    // One row per product: retailer listings of the same product share this
    // key and live in catalog_item_offers. See catalogProductKey().
    productKey: text('product_key').unique(),
    weight: real('weight'),
    weightUnit: text('weight_unit').$type<WeightUnit>(),
    description: text('description'),
    categories: jsonb('categories').$type<string[]>(),
    images: jsonb('images').$type<string[]>(),
    brand: text('brand'),
    model: text('model'),
    ratingValue: real('rating_value'),
    color: text('color'),
    size: text('size'),
    price: real('price'),
    availability: availabilityEnum('availability'),
    seller: text('seller'),
    productSku: text('product_sku'),
    material: text('material'),
    currency: text('currency'),
    condition: text('condition'),
    reviewCount: integer('review_count'),

    variants:
      jsonb('variants').$type<
        Array<{
          attribute: string;
          values: string[];
        }>
      >(),

    techs: jsonb('techs').$type<Record<string, string>>(),

    links:
      jsonb('links').$type<
        Array<{
          title: string;
          url: string;
        }>
      >(),

    reviews:
      jsonb('reviews').$type<
        Array<{
          user_name: string;
          user_avatar?: string | null;
          context?: Record<string, string> | null;
          recommends?: boolean | null;
          rating: number;
          title: string;
          text: string;
          date: string;
          images?: string[] | null;
          upvotes?: number | null;
          downvotes?: number | null;
          verified?: boolean | null;
        }>
      >(),

    qas: jsonb('qas').$type<
      Array<{
        question: string;
        user?: string | null;
        date: string;
        answers: Array<{
          a: string;
          date: string;
          user?: string | null;
          upvotes?: number | null;
        }>;
      }>
    >(),

    faqs: jsonb('faqs').$type<
      Array<{
        question: string;
        answer: string;
      }>
    >(),
    embedding: vector('embedding', { dimensions: 1536 }),

    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    embeddingIndex: index('embedding_idx').using('hnsw', table.embedding.op('vector_cosine_ops')),
  }),
);

// Retailer listings (size/colour variants, other sellers) of a catalog product.
// Deliberately thin: no embedding or content JSONB, so writes here never touch
// the catalog HNSW index.
export const catalogItemOffers = pgTable(
  'catalog_item_offers',
  {
    id: serial('id').primaryKey(),
    catalogItemId: integer('catalog_item_id')
      .references(() => catalogItems.id, { onDelete: 'cascade' })
      .notNull(),
    sku: text('sku').unique().notNull(),
    productUrl: text('product_url').notNull(),
    price: real('price'),
    currency: text('currency'),
    seller: text('seller'),
    availability: availabilityEnum('availability'),
    color: text('color'),
    size: text('size'),
    condition: text('condition'),
    productSku: text('product_sku'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('catalog_item_offers_catalog_item_id_idx').on(table.catalogItemId)],
);

// Pack items table
export const packItems = pgTable(
  'pack_items',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    weight: real('weight').notNull(),
    weightUnit: text('weight_unit').notNull().$type<WeightUnit>(),
    quantity: integer('quantity').default(1).notNull(),
    category: text('category'),
    consumable: boolean('consumable').notNull().default(false),
    worn: boolean('worn').notNull().default(false),
    image: text('image'),
    notes: text('notes'),
    packId: text('pack_id')
      .references(() => packs.id, { onDelete: 'cascade' })
      .notNull(),
    catalogItemId: integer('catalog_item_id').references(() => catalogItems.id),
    userId: text('user_id')
      .references(() => users.id)
      .notNull(),
    deleted: boolean('deleted').notNull().default(false),
    isAIGenerated: boolean('is_ai_generated').notNull().default(false),
    templateItemId: text('template_item_id').references(() => packTemplateItems.id),
    // The owned gear this entry carries; see docs/features/gear-inventory.md.
    gearItemId: text('gear_item_id').references(() => gearItems.id, { onDelete: 'set null' }),
    embedding: vector('embedding', { dimensions: 1536 }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    embeddingIndex: index('pack_items_embedding_idx').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops'),
    ),
  }),
);

// A piece of gear the user owns, held once whether or not it is in a pack.
// Pack items link to it via pack_items.gear_item_id. See
// docs/features/gear-inventory.md.
export const gearItems = pgTable(
  'gear_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    category: text('category'),
    brand: text('brand'),
    weight: real('weight').notNull().default(0),
    weightUnit: text('weight_unit').notNull().$type<WeightUnit>(),
    quantity: integer('quantity').default(1).notNull(),
    image: text('image'),
    purchasePrice: real('purchase_price'),
    purchaseDate: timestamp('purchase_date'),
    notes: text('notes'),
    status: text('status', { enum: ['active', 'retired'] })
      .notNull()
      .default('active'),
    catalogItemId: integer('catalog_item_id').references(() => catalogItems.id, {
      onDelete: 'set null',
    }),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('gear_items_user_id_idx').on(table.userId)],
);

// Gear the user still needs to buy. Marking it purchased creates the gear
// item it becomes. See docs/features/shopping-list.md.
export const shoppingListItems = pgTable(
  'shopping_list_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    category: text('category'),
    brand: text('brand'),
    quantity: integer('quantity').default(1).notNull(),
    weight: real('weight'),
    weightUnit: text('weight_unit').$type<WeightUnit>(),
    image: text('image'),
    estimatedPrice: real('estimated_price'),
    notes: text('notes'),
    catalogItemId: integer('catalog_item_id').references(() => catalogItems.id, {
      onDelete: 'set null',
    }),
    packId: text('pack_id').references(() => packs.id, { onDelete: 'set null' }),
    packItemId: text('pack_item_id').references(() => packItems.id, { onDelete: 'set null' }),
    purchasedAt: timestamp('purchased_at'),
    // The gear item created when this was marked purchased.
    gearItemId: text('gear_item_id').references(() => gearItems.id, { onDelete: 'set null' }),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('shopping_list_items_user_id_idx').on(table.userId)],
);

export type GearItem = InferSelectModel<typeof gearItems>;
export type NewGearItem = InferInsertModel<typeof gearItems>;
export type ShoppingListItem = InferSelectModel<typeof shoppingListItems>;
export type NewShoppingListItem = InferInsertModel<typeof shoppingListItems>;

export const packWeightHistory = pgTable('weight_history', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  packId: text('pack_id')
    .references(() => packs.id, { onDelete: 'cascade' })
    .notNull(),
  weight: real('weight').notNull(),
  localCreatedAt: timestamp('local_created_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const packTemplates = pgTable('pack_templates', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  category: text('category').notNull(),
  userId: text('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  image: text('image'),
  tags: jsonb('tags').$type<string[]>(),
  isAppTemplate: boolean('is_app_template').notNull().default(false),
  deleted: boolean('deleted').notNull().default(false),
  contentSource: text('content_source'),
  contentId: text('content_id'),

  localCreatedAt: timestamp('local_created_at').notNull(),
  localUpdatedAt: timestamp('local_updated_at').notNull(),

  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const packTemplateItems = pgTable('pack_template_items', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  weight: real('weight').notNull(),
  weightUnit: text('weight_unit').notNull().$type<WeightUnit>(),
  quantity: integer('quantity').default(1).notNull(),
  category: text('category'),
  consumable: boolean('consumable').notNull().default(false),
  worn: boolean('worn').notNull().default(false),
  image: text('image'),
  notes: text('notes'),
  packTemplateId: text('pack_template_id')
    .references(() => packTemplates.id, { onDelete: 'cascade' })
    .notNull(),
  catalogItemId: integer('catalog_item_id').references(() => catalogItems.id),
  userId: text('user_id')
    .references(() => users.id)
    .notNull(),
  deleted: boolean('deleted').notNull().default(false),

  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Trail condition reports table
export const trailConditionReports = pgTable(
  'trail_condition_reports',
  {
    id: text('id').primaryKey(),
    // `trails.id` on the trail database (OSM_DATABASE_URL), so no FK. Null for
    // a pinned report, where the hiker dropped a pin on an unmapped place.
    trailId: text('trail_id'),
    // Display name: the trail's name when picked, the pin's label otherwise.
    trailName: text('trail_name').notNull(),
    trailRegion: text('trail_region'),
    // Where the report was written; for a pinned report, the pin.
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    surface: text('surface').notNull(),
    overallCondition: text('overall_condition').notNull(),
    hazards: jsonb('hazards').$type<string[]>().notNull().default([]),
    waterCrossings: integer('water_crossings').notNull().default(0),
    waterCrossingDifficulty: text('water_crossing_difficulty'),
    notes: text('notes'),
    photos: jsonb('photos').$type<string[]>().notNull().default([]),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tripId: text('trip_id').references(() => trips.id, { onDelete: 'set null' }),
    deleted: boolean('deleted').notNull().default(false),
    localCreatedAt: timestamp('local_created_at').notNull(),
    localUpdatedAt: timestamp('local_updated_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    userIdIdx: index('trail_condition_reports_user_id_idx').on(table.userId),
    activeCreatedIdx: index('trail_condition_reports_active_created_idx').on(
      table.deleted,
      table.createdAt.desc(),
    ),
    trailNameIdx: index('trail_condition_reports_trail_name_idx').on(table.trailName),
    trailIdCreatedIdx: index('trail_condition_reports_trail_id_created_idx')
      .on(table.trailId, table.createdAt.desc())
      .where(sql`${table.trailId} IS NOT NULL AND ${table.deleted} = false`),
    tripIdIdx: index('trail_condition_reports_trip_id_idx')
      .on(table.tripId)
      .where(sql`${table.tripId} IS NOT NULL`),
  }),
);

export const trailConditionFlagReasonEnum = pgEnum('trail_condition_flag_reason', [
  'inaccurate',
  'offensive',
  'spam',
]);
export const trailConditionFlagStatusEnum = pgEnum('trail_condition_flag_status', [
  'pending',
  'dismissed',
  'removed',
]);

// A hiker flagging someone else's trail report for PackRat to review. The
// report disappears for the flagger at once; review decides it for everyone.
export const trailConditionReportFlags = pgTable(
  'trail_condition_report_flags',
  {
    id: serial('id').primaryKey(),
    reporterId: text('reporter_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reportId: text('report_id')
      .references(() => trailConditionReports.id, { onDelete: 'cascade' })
      .notNull(),
    reason: trailConditionFlagReasonEnum('reason').notNull(),
    status: trailConditionFlagStatusEnum('status').default('pending').notNull(),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('trail_condition_report_flags_reporter_report_unique').on(
      table.reporterId,
      table.reportId,
    ),
    index('trail_condition_report_flags_status_idx').on(table.status),
  ],
);

// Reports a hiker has opened or seen in a trip's conditions section. What's
// absent here is unread: it marks the trip and holds back no notification.
export const trailConditionReportReads = pgTable(
  'trail_condition_report_reads',
  {
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reportId: text('report_id')
      .references(() => trailConditionReports.id, { onDelete: 'cascade' })
      .notNull(),
    readAt: timestamp('read_at').defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.reportId] })],
);

// When a trip last got a trail-conditions notification, so it gets at most one a day.
export const tripConditionNotificationState = pgTable('trip_condition_notification_state', {
  tripId: text('trip_id')
    .primaryKey()
    .references(() => trips.id, { onDelete: 'cascade' }),
  lastNotifiedAt: timestamp('last_notified_at').notNull(),
});

// Per-user notification switches. A missing row means every switch is on.
export const notificationPreferences = pgTable('notification_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  trailConditions: boolean('trail_conditions').default(true).notNull(),
  // Pushes about weather alerts at the destination of any of the user's trips.
  tripWeather: boolean('trip_weather').default(true).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * What actually happened on a finished trip, read back by trip stats. Distances
 * and elevations are metres whatever the user's display unit. `route` is a
 * Google encoded polyline (precision 5), simplified on device before upload.
 */
export type TripLog = {
  activities: string[];
  distanceMeters?: number | null;
  elevationGainMeters?: number | null;
  route?: string | null;
  source?: 'manual' | 'track' | 'trail' | null;
  summits?: TripSummit[] | null;
  trails?: TripTrail[] | null;
  /** Set by the user; null means the app reads it from where the trip was. */
  landscape?: 'desert' | 'mountain' | 'forest' | 'coastal' | 'water' | 'grassland' | 'polar' | null;
  /** Places marked along the way, with optional notes. */
  waypoints?: TripWaypoint[] | null;
};

/** A place marked on a trip. `createdAt` is ISO 8601. */
export type TripWaypoint = {
  id: string;
  name: string;
  note?: string | null;
  latitude: number;
  longitude: number;
  elevationMeters?: number | null;
  createdAt: string;
};

/** A trail walked on a trip; `id` is `trails.id` on the trail database. */
export type TripTrail = {
  id: string;
  name: string;
  lengthMeters?: number | null;
};

/** A named peak reached on a trip. `osmId` is the OpenStreetMap node it was picked from. */
export type TripSummit = {
  name: string;
  elevationMeters?: number | null;
  latitude: number;
  longitude: number;
  osmId?: number | null;
};

export const trips = pgTable('trips', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  startDate: timestamp('start_date'),
  endDate: timestamp('end_date'),
  location: jsonb('location').$type<{ latitude: number; longitude: number; name?: string }>(),
  notes: text('notes'),
  // The trip's "Before you go" list: non-gear tasks (permits, passes,
  // reservations) the user ticks off before leaving.
  checklist: jsonb('checklist').$type<{ id: string; title: string; done: boolean }[]>(),
  userId: text('user_id')
    .references(() => users.id)
    .notNull(),
  packId: text('pack_id').references(() => packs.id, { onDelete: 'set null' }),
  // The trail the trip is for: `trails.id` on the trail database
  // (OSM_DATABASE_URL), so no FK. The name is kept so the trip can show it
  // without a trail-database round trip.
  trailId: text('trail_id'),
  trailName: text('trail_name'),
  // What the trip is for (hiking, paddling, …), from the trip activities the log also uses.
  // Planned up front, so gap analysis and suggestions can use it before the trip happens.
  activity: text('activity', {
    enum: [
      'hiking',
      'backpacking',
      'camping',
      'climbing',
      'mountaineering',
      'paddling',
      'skiing',
      'biking',
      'other',
    ],
  }),
  // Lifecycle: a trip is planned until the user starts it, and complete once
  // they mark themselves safe (or finish it without a safety check-in).
  status: text('status', { enum: ['planned', 'in_progress', 'complete'] })
    .notNull()
    .default('planned'),
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
  // The route the user intends to follow (e.g. an imported GPX track), used
  // to notice when a safety check-in drifts well off it.
  plannedRoute: jsonb('planned_route').$type<{ latitude: number; longitude: number }[]>(),
  log: jsonb('log').$type<TripLog>(),
  excludedFromStats: boolean('excluded_from_stats').notNull().default(false),
  // Whether this trip pushes weather alerts at its destination; see
  // docs/features/trip-weather.md.
  weatherAlerts: boolean('weather_alerts').notNull().default(true),
  localCreatedAt: timestamp('local_created_at').notNull(),
  localUpdatedAt: timestamp('local_updated_at').notNull(),
  deleted: boolean('deleted').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * A user's trip stats goal. `annual` goals cover `year` and reset on 1 January;
 * `custom` goals run from `startDate` to `endDate` and carry a user-chosen name.
 * The list goals count every trip ever, with an optional `endDate` to pace
 * against: `longTrail` follows the trail named by `trailCode` (metric
 * `distance`, target its length in metres), `peakList` ticks off `peaks`
 * (metric `summits`), and `parkList` ticks off `parkCodes`, or all National
 * Parks when that is null (metric `parks`).
 * `target` is in the metric's base unit: a count, or metres for distance and
 * elevation. Progress is never stored — clients work it out from the trips.
 */
export const tripGoals = pgTable(
  'trip_goals',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind')
      .$type<'annual' | 'custom' | 'longTrail' | 'peakList' | 'parkList'>()
      .notNull(),
    metric: text('metric')
      .$type<'trips' | 'nights' | 'days' | 'distance' | 'elevation' | 'summits' | 'parks'>()
      .notNull(),
    target: real('target').notNull(),
    year: integer('year'),
    name: text('name'),
    startDate: timestamp('start_date'),
    endDate: timestamp('end_date'),
    /** `longTrail` goals only, e.g. "PCT". */
    trailCode: text('trail_code'),
    /** `peakList` goals only. */
    peaks: jsonb('peaks').$type<TripSummit[]>(),
    /** `parkList` goals only; null means every park. */
    parkCodes: jsonb('park_codes').$type<string[]>(),
    localCreatedAt: timestamp('local_created_at').notNull(),
    localUpdatedAt: timestamp('local_updated_at').notNull(),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('trip_goals_user_id_idx').on(table.userId)],
);

/**
 * Per-user trip stats choices that follow the account across devices: whether
 * stats are on, and the optional reason given for the break before a comeback.
 * The reason applies only to the comeback that ended at `breakReasonTripId`.
 */
export const tripStatsSettings = pgTable('trip_stats_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** Null until the user answers the opt-in; false hides stats and keeps the logs. */
  enabled: boolean('enabled'),
  breakReason: text('break_reason').$type<'injury' | 'illness' | 'life' | 'season'>(),
  breakReasonTripId: text('break_reason_trip_id'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * Park visits and summits a user adds by hand, for outings from before they
 * used PackRat. Visits and summits that come from trips live on the trip's
 * log or location instead. `park` rows carry `parkCode` (the NPS unit code);
 * `summit` rows carry the peak's name, position and elevation.
 */
export const tripStatsEntries = pgTable(
  'trip_stats_entries',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').$type<'park' | 'summit'>().notNull(),
    parkCode: text('park_code'),
    name: text('name'),
    elevationMeters: real('elevation_meters'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    osmId: bigint('osm_id', { mode: 'number' }),
    /** The day of the visit or climb, as UTC midnight. Null when the user doesn't remember. */
    date: timestamp('date'),
    localCreatedAt: timestamp('local_created_at').notNull(),
    localUpdatedAt: timestamp('local_updated_at').notNull(),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('trip_stats_entries_user_id_idx').on(table.userId)],
);

// Relations

export const packsRelations = relations(packs, ({ one, many }) => ({
  user: one(users, { fields: [packs.userId], references: [users.id] }),
  items: many(packItems),
}));

export const packItemsRelations = relations(packItems, ({ one }) => ({
  pack: one(packs, { fields: [packItems.packId], references: [packs.id] }),
  user: one(users, { fields: [packItems.userId], references: [users.id] }),
  catalogItem: one(catalogItems, {
    fields: [packItems.catalogItemId],
    references: [catalogItems.id],
  }),
  gearItem: one(gearItems, { fields: [packItems.gearItemId], references: [gearItems.id] }),
}));

export const gearItemsRelations = relations(gearItems, ({ one, many }) => ({
  user: one(users, { fields: [gearItems.userId], references: [users.id] }),
  catalogItem: one(catalogItems, {
    fields: [gearItems.catalogItemId],
    references: [catalogItems.id],
  }),
  packItems: many(packItems),
}));

export const shoppingListItemsRelations = relations(shoppingListItems, ({ one }) => ({
  user: one(users, { fields: [shoppingListItems.userId], references: [users.id] }),
  catalogItem: one(catalogItems, {
    fields: [shoppingListItems.catalogItemId],
    references: [catalogItems.id],
  }),
}));

export const catalogItemsRelations = relations(catalogItems, ({ many }) => ({
  packItems: many(packItems),
  etlJobs: many(catalogItemEtlJobs),
}));

export const packWeightHistoryRelations = relations(packWeightHistory, ({ one }) => ({
  pack: one(packs, { fields: [packWeightHistory.packId], references: [packs.id] }),
}));

export const tripsRelations = relations(trips, ({ one }) => ({
  user: one(users, { fields: [trips.userId], references: [users.id] }),
  pack: one(packs, { fields: [trips.packId], references: [packs.id] }),
}));

export const reportedContent = pgTable('reported_content', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .references(() => users.id)
    .notNull(),
  userQuery: text('user_query').notNull(),
  aiResponse: text('ai_response').notNull(),
  reason: text('reason').notNull(),
  userComment: text('user_comment'),
  status: text('status').default('pending').notNull(),
  reviewed: boolean('reviewed').default(false),
  reviewedBy: text('reviewed_by').references(() => users.id),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reportedContentRelations = relations(reportedContent, ({ one }) => ({
  user: one(users, { fields: [reportedContent.userId], references: [users.id] }),
  reviewer: one(users, { fields: [reportedContent.reviewedBy], references: [users.id] }),
}));

export const packTemplatesRelations = relations(packTemplates, ({ one, many }) => ({
  user: one(users, { fields: [packTemplates.userId], references: [users.id] }),
  items: many(packTemplateItems),
}));

export const packTemplateItemsRelations = relations(packTemplateItems, ({ one }) => ({
  template: one(packTemplates, {
    fields: [packTemplateItems.packTemplateId],
    references: [packTemplates.id],
  }),
  user: one(users, { fields: [packTemplateItems.userId], references: [users.id] }),
  catalogItem: one(catalogItems, {
    fields: [packTemplateItems.catalogItemId],
    references: [catalogItems.id],
  }),
}));

export const invalidItemLogs = pgTable('invalid_item_logs', {
  id: serial('id').primaryKey(),
  jobId: text('job_id')
    .references(() => etlJobs.id)
    .notNull(),
  errors: jsonb('errors').notNull().$type<ValidationError[]>(),
  rawData: jsonb('raw_data').notNull(),
  rowIndex: integer('row_index').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export type InvalidItemLog = typeof invalidItemLogs.$inferSelect;
export type NewInvalidItemLog = typeof invalidItemLogs.$inferInsert;

const etlJobStatusEnum = pgEnum('etl_job_status', ['running', 'completed', 'failed']);

export const etlJobs = pgTable(
  'etl_jobs',
  {
    id: text('id').primaryKey(),
    status: etlJobStatusEnum('status').notNull(),
    source: text('source').notNull(),
    filename: text('filename').notNull(),
    startedAt: timestamp('started_at').notNull(),
    completedAt: timestamp('completed_at'),
    totalProcessed: integer('total_processed'),
    totalValid: integer('total_valid'),
    totalInvalid: integer('total_invalid'),
    scraperRevision: text('scraper_revision').notNull(),
    // Workflows-aware columns. workflowInstanceId links the row to its
    // CatalogEtlWorkflow instance (null on legacy queue-path rows; set on
    // workflow-path rows). totalEmbeddingFailures counts SKUs that were
    // upserted without embeddings because generateManyEmbeddings threw —
    // observable degradation signal for the embedding service.
    workflowInstanceId: text('workflow_instance_id'),
    totalEmbeddingFailures: integer('total_embedding_failures').default(0).notNull(),
    // Post-ingestion row-count verification, written by the admin reconcile
    // endpoint. verifiedRowCount is the logical CSV row count parsed from
    // the R2 source; mismatches against totalProcessed indicate data drift.
    verifiedAt: timestamp('verified_at'),
    verifiedRowCount: integer('verified_row_count'),
    // R2 source provenance captured at ingest time. Repair-from-scratch
    // refuses to re-ingest when the live R2 etag no longer matches the
    // stored value (unless overridden with ?force=true) so a scraper
    // overwrite mid-flight can't be silently re-applied under the old
    // (source, filename).
    sourceEtag: text('source_etag'),
    sourceLastModified: timestamp('source_last_modified'),
    // Audit trail for repair-from-scratch / retry. supersededByJobId
    // points at the ORIGINAL job (the new repair-job row carries the
    // pointer); supersededAt is the time of supersession. CHECK
    // constraint prevents self-reference.
    supersededByJobId: text('superseded_by_job_id').references((): AnyPgColumn => etlJobs.id, {
      onDelete: 'set null',
    }),
    supersededAt: timestamp('superseded_at'),
  },
  (table) => ({
    scraperRevisionIdx: index('etl_jobs_scraper_revision_idx').on(table.scraperRevision),
    workflowInstanceIdIdx: index('etl_jobs_workflow_instance_id_idx').on(table.workflowInstanceId),
    supersededByIdx: index('etl_jobs_superseded_by_idx').on(table.supersededByJobId),
    noSelfSupersede: check(
      'etl_jobs_no_self_supersede',
      sql`${table.supersededByJobId} IS NULL OR ${table.supersededByJobId} <> ${table.id}`,
    ),
  }),
);

export type ETLJob = typeof etlJobs.$inferSelect;
export type NewETLJob = typeof etlJobs.$inferInsert;

export const etlJobsRelations = relations(etlJobs, ({ many }) => ({
  logs: many(invalidItemLogs),
  catalogItems: many(catalogItemEtlJobs),
}));

export const invalidItemLogsRelations = relations(invalidItemLogs, ({ one }) => ({
  job: one(etlJobs, { fields: [invalidItemLogs.jobId], references: [etlJobs.id] }),
}));

export const catalogItemEtlJobs = pgTable('catalog_item_etl_jobs', {
  id: serial('id').primaryKey(),
  catalogItemId: integer('catalog_item_id')
    .references(() => catalogItems.id, { onDelete: 'cascade' })
    .notNull(),
  etlJobId: text('etl_job_id')
    .references(() => etlJobs.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const catalogItemEtlJobsRelations = relations(catalogItemEtlJobs, ({ one }) => ({
  catalogItem: one(catalogItems, {
    fields: [catalogItemEtlJobs.catalogItemId],
    references: [catalogItems.id],
  }),
  etlJob: one(etlJobs, { fields: [catalogItemEtlJobs.etlJobId], references: [etlJobs.id] }),
}));

// Infer model types
export type User = InferSelectModel<typeof users>;
export type NewUser = InferInsertModel<typeof users>;
export type Session = InferSelectModel<typeof session>;
export type NewSession = InferInsertModel<typeof session>;
export type Account = InferSelectModel<typeof account>;
export type NewAccount = InferInsertModel<typeof account>;
export type Verification = InferSelectModel<typeof verification>;
export type NewVerification = InferInsertModel<typeof verification>;
export type Jwks = InferSelectModel<typeof jwks>;
export type NewJwks = InferInsertModel<typeof jwks>;
export type OAuthClient = InferSelectModel<typeof oauthClient>;
export type NewOAuthClient = InferInsertModel<typeof oauthClient>;
export type OAuthRefreshToken = InferSelectModel<typeof oauthRefreshToken>;
export type NewOAuthRefreshToken = InferInsertModel<typeof oauthRefreshToken>;
export type OAuthAccessToken = InferSelectModel<typeof oauthAccessToken>;
export type NewOAuthAccessToken = InferInsertModel<typeof oauthAccessToken>;
export type OAuthConsent = InferSelectModel<typeof oauthConsent>;
export type NewOAuthConsent = InferInsertModel<typeof oauthConsent>;
export type Pack = InferSelectModel<typeof packs>;
export type PackWithItems = Pack & { items: PackItem[] };
export type NewPack = InferInsertModel<typeof packs>;
export type PackMember = InferSelectModel<typeof packMembers>;
export type PackInvite = InferSelectModel<typeof packInvites>;
export type PackSharing = InferSelectModel<typeof packSharing>;
export type CatalogItem = InferSelectModel<typeof catalogItems>;
export type NewCatalogItem = InferInsertModel<typeof catalogItems>;
export type CatalogItemOffer = InferSelectModel<typeof catalogItemOffers>;
export type NewCatalogItemOffer = InferInsertModel<typeof catalogItemOffers>;
export type PackItem = InferSelectModel<typeof packItems>;
export type NewPackItem = InferInsertModel<typeof packItems>;
export type ReportedContent = InferSelectModel<typeof reportedContent>;
export type NewReportedContent = InferInsertModel<typeof reportedContent>;
export type PackTemplate = InferSelectModel<typeof packTemplates>;
export type NewPackTemplate = InferInsertModel<typeof packTemplates>;
export type PackTemplateItem = InferSelectModel<typeof packTemplateItems>;
export type NewPackTemplateItem = InferInsertModel<typeof packTemplateItems>;
export type TrailConditionReport = InferSelectModel<typeof trailConditionReports>;
export type TrailConditionReportFlag = InferSelectModel<typeof trailConditionReportFlags>;
export type NewTrailConditionReport = InferInsertModel<typeof trailConditionReports>;
export type Trip = InferSelectModel<typeof trips>;
export type NewTrip = InferInsertModel<typeof trips>;
export type PackTemplateWithItems = PackTemplate & { items: PackTemplateItem[] };

// Social Feed tables
export const posts = pgTable('posts', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  caption: text('caption'),
  images: jsonb('images').$type<string[]>().notNull(),
  // Unguessable id for the public share page, so post pages can't be enumerated.
  publicId: text('public_id').unique().notNull().default(sql`gen_random_uuid()::text`),
  captionEditedAt: timestamp('caption_edited_at'),
  // Set by the author (soft delete) or by a moderator (removal). Either hides the post.
  deletedAt: timestamp('deleted_at'),
  removedAt: timestamp('removed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const postLikes = pgTable(
  'post_likes',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    uniquePostUser: unique('post_likes_post_id_user_id_unique').on(table.postId, table.userId),
  }),
);

export const postComments = pgTable('post_comments', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  userId: text('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  parentCommentId: integer('parent_comment_id').references((): AnyPgColumn => postComments.id, {
    onDelete: 'cascade',
  }),
  editedAt: timestamp('edited_at'),
  deletedAt: timestamp('deleted_at'),
  removedAt: timestamp('removed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const commentLikes = pgTable(
  'comment_likes',
  {
    id: serial('id').primaryKey(),
    commentId: integer('comment_id')
      .references(() => postComments.id, { onDelete: 'cascade' })
      .notNull(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    uniqueCommentUser: unique('comment_likes_comment_id_user_id_unique').on(
      table.commentId,
      table.userId,
    ),
  }),
);

export const postTags = pgTable(
  'post_tags',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    taggedBy: text('tagged_by')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('post_tags_post_id_user_id_unique').on(table.postId, table.userId),
    index('post_tags_user_id_idx').on(table.userId),
  ],
);

export const postSaves = pgTable(
  'post_saves',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [unique('post_saves_post_id_user_id_unique').on(table.postId, table.userId)],
);

export const userBlocks = pgTable(
  'user_blocks',
  {
    id: serial('id').primaryKey(),
    blockerId: text('blocker_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blockedId: text('blocked_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('user_blocks_blocker_id_blocked_id_unique').on(table.blockerId, table.blockedId),
    index('user_blocks_blocked_id_idx').on(table.blockedId),
  ],
);

export const feedReportReasonEnum = pgEnum('feed_report_reason', [
  'spam',
  'harassment',
  'inappropriate',
]);
export const feedReportStatusEnum = pgEnum('feed_report_status', [
  'pending',
  'dismissed',
  'removed',
]);

// A report targets exactly one post or one comment.
export const feedReports = pgTable(
  'feed_reports',
  {
    id: serial('id').primaryKey(),
    reporterId: text('reporter_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id').references(() => posts.id, { onDelete: 'cascade' }),
    commentId: integer('comment_id').references(() => postComments.id, { onDelete: 'cascade' }),
    reason: feedReportReasonEnum('reason').notNull(),
    status: feedReportStatusEnum('status').default('pending').notNull(),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    check(
      'feed_reports_one_target',
      sql`(${table.postId} IS NULL) <> (${table.commentId} IS NULL)`,
    ),
    index('feed_reports_status_idx').on(table.status),
    index('feed_reports_reporter_id_idx').on(table.reporterId),
  ],
);

// Per-user social preferences and moderation state. A missing row means defaults.
export const socialSettings = pgTable('social_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  allowTagging: boolean('allow_tagging').default(true).notNull(),
  notifyTags: boolean('notify_tags').default(true).notNull(),
  notifyComments: boolean('notify_comments').default(true).notNull(),
  notifyReplies: boolean('notify_replies').default(true).notNull(),
  // Set by a moderator. Hides everything the user has posted until cleared.
  suspendedAt: timestamp('suspended_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const postsRelations = relations(posts, ({ one, many }) => ({
  user: one(users, { fields: [posts.userId], references: [users.id] }),
  likes: many(postLikes),
  comments: many(postComments),
  tags: many(postTags),
}));

export const postTagsRelations = relations(postTags, ({ one }) => ({
  post: one(posts, { fields: [postTags.postId], references: [posts.id] }),
  user: one(users, { fields: [postTags.userId], references: [users.id] }),
}));

export const postLikesRelations = relations(postLikes, ({ one }) => ({
  post: one(posts, { fields: [postLikes.postId], references: [posts.id] }),
  user: one(users, { fields: [postLikes.userId], references: [users.id] }),
}));

export const postCommentsRelations = relations(postComments, ({ one, many }) => ({
  post: one(posts, { fields: [postComments.postId], references: [posts.id] }),
  user: one(users, { fields: [postComments.userId], references: [users.id] }),
  likes: many(commentLikes),
}));

export const commentLikesRelations = relations(commentLikes, ({ one }) => ({
  comment: one(postComments, { fields: [commentLikes.commentId], references: [postComments.id] }),
  user: one(users, { fields: [commentLikes.userId], references: [users.id] }),
}));

export type Post = InferSelectModel<typeof posts>;
export type NewPost = InferInsertModel<typeof posts>;
export type PostLike = InferSelectModel<typeof postLikes>;
export type NewPostLike = InferInsertModel<typeof postLikes>;
export type PostComment = InferSelectModel<typeof postComments>;
export type NewPostComment = InferInsertModel<typeof postComments>;
export type CommentLike = InferSelectModel<typeof commentLikes>;
export type NewCommentLike = InferInsertModel<typeof commentLikes>;
export type PostTag = InferSelectModel<typeof postTags>;
export type PostSave = InferSelectModel<typeof postSaves>;
export type UserBlock = InferSelectModel<typeof userBlocks>;
export type FeedReport = InferSelectModel<typeof feedReports>;
export type SocialSettings = InferSelectModel<typeof socialSettings>;

export const featureAccess = pgTable('feature_access', {
  key: text('key').primaryKey(),
  label: text('label').notNull(),
  description: text('description'),
  earlyAccessUntil: timestamp('early_access_until'),
  releasedAt: timestamp('released_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type FeatureAccess = InferSelectModel<typeof featureAccess>;
export type NewFeatureAccess = InferInsertModel<typeof featureAccess>;

// Stores only overrides — a missing key falls back to the coded default in
// packages/config's FeatureFlag map. See packages/api's featureFlagsService.
export const featureFlags = pgTable('feature_flags', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type FeatureFlagRow = InferSelectModel<typeof featureFlags>;
export type NewFeatureFlagRow = InferInsertModel<typeof featureFlags>;

// The client surfaces a flag can be targeted at. `ios` and `android` cover the
// Expo app; `ios` and `macos` cover the Swift app.
//
// Two absences are deliberate. The watch has no network of its own — it reads
// what the phone sends — so it inherits the phone's answer. Expo's web build
// reads flags too, but web is not a targetable platform here: an unrecognised
// platform resolves to the global value, so web keeps working without being
// separately steerable.
export const clientPlatformEnum = pgEnum('client_platform', ['ios', 'android', 'macos']);

// Per-platform overrides layered on top of `feature_flags`. A row here wins for
// that platform only; a platform with no row inherits the global value, which
// in turn falls back to the coded default. Kept as a separate table rather than
// columns on feature_flags so adding a platform is a migration on one enum
// instead of a schema change per surface, and so a flag with no platform
// targeting costs no extra storage.
export const featureFlagPlatformOverrides = pgTable(
  'feature_flag_platform_overrides',
  {
    key: text('key')
      .notNull()
      .references(() => featureFlags.key, { onDelete: 'cascade' }),
    platform: clientPlatformEnum('platform').notNull(),
    enabled: boolean('enabled').notNull(),
    // Why this platform differs. Worth recording: a platform-specific override
    // usually encodes a temporary reason (a broken build, a staged rollout)
    // that is otherwise lost the moment whoever set it moves on.
    reason: text('reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.key, table.platform] })],
);

export type FeatureFlagPlatformOverrideRow = InferSelectModel<typeof featureFlagPlatformOverrides>;
export type NewFeatureFlagPlatformOverrideRow = InferInsertModel<
  typeof featureFlagPlatformOverrides
>;

// Per-user RevenueCat entitlement state, kept in sync by the RevenueCat webhook
// (packages/api's revenuecatWebhook route). This is the server's source of
// truth for `hasPro`: server-side gating resolves a viewer's Pro status from an
// active, unexpired row here rather than trusting the device. One row per
// (user, entitlement); the webhook upserts on purchase/renewal/expiry/etc.
export const entitlements = pgTable(
  'entitlements',
  {
    id: serial('id').primaryKey(),
    // The app user id RevenueCat reports (our users.id when the user is
    // identified). Kept as raw text so anonymous ids are still recordable.
    rcAppUserId: text('rc_app_user_id').notNull(),
    // FK to users.id when the RC app user id maps to a known account; null for
    // anonymous/unidentified purchasers. Nullable + set null on delete so an
    // account deletion never orphans or blocks webhook writes.
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    // RevenueCat entitlement identifier, e.g. 'PackRat Pro'.
    entitlementId: text('entitlement_id').notNull(),
    // Whether the entitlement is currently granted. Derived from the event type
    // and `expiresAt`; a lapsed/expired entitlement is stored with isActive=false.
    isActive: boolean('is_active').default(false).notNull(),
    // When the entitlement expires (null for non-expiring/lifetime grants).
    expiresAt: timestamp('expires_at'),
    // 'APP_STORE' | 'PLAY_STORE' | 'STRIPE' | ... as reported by RevenueCat.
    store: text('store'),
    productId: text('product_id'),
    // Original RevenueCat event id, for idempotent webhook handling / audit.
    lastEventId: text('last_event_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    unique('entitlements_app_user_entitlement_unique').on(table.rcAppUserId, table.entitlementId),
    index('entitlements_user_id_idx').on(table.userId),
  ],
);

export type Entitlement = InferSelectModel<typeof entitlements>;
export type NewEntitlement = InferInsertModel<typeof entitlements>;

// A user-chosen location to monitor for weather alerts. Watching is always
// explicit — nothing here is derived from search history or trips. See
// docs/features/weather-alerts.md ADR-002.
export const weatherWatchedLocations = pgTable(
  'weather_watched_locations',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    // WeatherAPI.com's numeric location id — the key used to poll this
    // location's forecast/alerts.
    weatherLocationId: integer('weather_location_id').notNull(),
    locationName: text('location_name').notNull(),
    region: text('region'),
    country: text('country'),
    lat: real('lat').notNull(),
    lon: real('lon').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    unique('weather_watched_locations_user_location_unique').on(
      table.userId,
      table.weatherLocationId,
    ),
    index('weather_watched_locations_weather_location_id_idx').on(table.weatherLocationId),
  ],
);

export type WeatherWatchedLocation = InferSelectModel<typeof weatherWatchedLocations>;
export type NewWeatherWatchedLocation = InferInsertModel<typeof weatherWatchedLocations>;

// Last-seen alert state per watched location, keyed by the location itself
// rather than per-user — the alert is a property of the place, so this row
// is shared by every user watching it and lets the polling cron dedupe both
// its own API calls and its notification fan-out across users. Poll tier
// tracks whether this location currently has an active alert, so the cron
// can check it more often while something is happening and fall back to a
// slower cadence once it resolves.
export const weatherLocationAlertState = pgTable('weather_location_alert_state', {
  weatherLocationId: integer('weather_location_id').primaryKey(),
  // Hash of the currently-active alert set (sorted event+effective per
  // alert — see diffAlerts.ts alertSetHash), used to detect a new or
  // changed alert without storing the full payload here.
  lastAlertHash: text('last_alert_hash'),
  // Identifiers of the alerts currently considered active, for diffing
  // new-vs-resolved on the next poll.
  lastAlertIds: jsonb('last_alert_ids').$type<string[]>().notNull().default([]),
  pollTier: text('poll_tier', { enum: ['baseline', 'elevated'] })
    .notNull()
    .default('baseline'),
  activeSince: timestamp('active_since'),
  lastPolledAt: timestamp('last_polled_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type WeatherLocationAlertState = InferSelectModel<typeof weatherLocationAlertState>;

// Last-seen weather alerts at an upcoming trip's destination, so the trip
// destination poll pushes each alert to the trip's owner once. Keyed by trip:
// a trip's destination is a coordinate, not a watched WeatherAPI location.
export const tripDestinationAlertState = pgTable('trip_destination_alert_state', {
  tripId: text('trip_id')
    .primaryKey()
    .references(() => trips.id, { onDelete: 'cascade' }),
  lastAlertIds: jsonb('last_alert_ids').$type<string[]>().notNull().default([]),
  lastPolledAt: timestamp('last_polled_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
export type NewWeatherLocationAlertState = InferInsertModel<typeof weatherLocationAlertState>;

// A device registered to receive push notifications. Genuinely new — no push
// infrastructure predates this feature. 'ios' and 'macos' tokens go to APNs
// (same bundle ID, so the same topic); 'android' tokens go to FCM.
export const userDeviceTokens = pgTable(
  'user_device_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    platform: text('platform', { enum: ['ios', 'android', 'macos'] }).notNull(),
    deviceToken: text('device_token').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  },
  (table) => [
    unique('user_device_tokens_user_id_device_token_unique').on(table.userId, table.deviceToken),
    index('user_device_tokens_user_id_idx').on(table.userId),
  ],
);

export type UserDeviceToken = InferSelectModel<typeof userDeviceTokens>;
export type NewUserDeviceToken = InferInsertModel<typeof userDeviceTokens>;

export const weatherWatchedLocationsRelations = relations(weatherWatchedLocations, ({ one }) => ({
  user: one(users, { fields: [weatherWatchedLocations.userId], references: [users.id] }),
}));

export const userDeviceTokensRelations = relations(userDeviceTokens, ({ one }) => ({
  user: one(users, { fields: [userDeviceTokens.userId], references: [users.id] }),
}));

// CapturedQuery is the per-query record stored in D1 metrics (packages/api/src/db/metricsDb.ts).
// Defined here so both the API (queryMetrics.ts) and the D1 schema (packages/db/src/d1Schema.ts)
// share the same type without a circular dependency.
export interface CapturedQuery {
  hash: string;
  preview: string;
  callSite?: string;
  durationMs: number;
  resultBytes: number;
}

// Safety check-in (#1916). Emergency contacts are people outside PackRat who
// are told when a trip starts, receive check-ins, and get an overdue alert if
// the user doesn't mark themselves safe by the expected return + grace.
export const emergencyContacts = pgTable(
  'emergency_contacts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    isDefault: boolean('is_default').notNull().default(false),
    // Set when the contact receives their first message, which explains who
    // added them and what being an emergency contact means.
    introducedAt: timestamp('introduced_at'),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('emergency_contacts_user_id_idx').on(table.userId),
    check(
      'emergency_contacts_phone_or_email',
      sql`${table.phone} IS NOT NULL OR ${table.email} IS NOT NULL`,
    ),
  ],
);

export type EmergencyContact = InferSelectModel<typeof emergencyContacts>;
export type NewEmergencyContact = InferInsertModel<typeof emergencyContacts>;

export const safetyCheckIns = pgTable(
  'safety_check_ins',
  {
    id: text('id').primaryKey(),
    tripId: text('trip_id')
      .references(() => trips.id, { onDelete: 'cascade' })
      .notNull(),
    userId: text('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status', { enum: ['active', 'safe', 'cancelled'] })
      .notNull()
      .default('active'),
    // Unguessable token for the public contacts page; the page stops working
    // once the check-in is no longer active.
    shareToken: text('share_token').notNull().unique(),
    expectedReturnAt: timestamp('expected_return_at').notNull(),
    // The phone's IANA time zone at start, so messages show times the way the
    // user and their contacts read them.
    timeZone: text('time_zone').notNull().default('UTC'),
    graceMinutes: integer('grace_minutes').notNull().default(120),
    identifyingGear: jsonb('identifying_gear')
      .$type<{ name: string; note?: string | null }[]>()
      .notNull()
      .default([]),
    trackingEnabled: boolean('tracking_enabled').notNull().default(false),
    // When the user started the trip on the phone, which may be earlier than
    // createdAt if the start was queued offline.
    startedAt: timestamp('started_at').notNull(),
    overdueAlertSentAt: timestamp('overdue_alert_sent_at'),
    offRouteNotifiedAt: timestamp('off_route_notified_at'),
    endedAt: timestamp('ended_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('safety_check_ins_user_id_idx').on(table.userId),
    index('safety_check_ins_trip_id_idx').on(table.tripId),
    index('safety_check_ins_status_expected_return_idx').on(table.status, table.expectedReturnAt),
  ],
);

export type SafetyCheckIn = InferSelectModel<typeof safetyCheckIns>;
export type NewSafetyCheckIn = InferInsertModel<typeof safetyCheckIns>;

// The contacts told about a check-in, snapshotted at start so editing or
// removing a contact mid-trip doesn't change who gets the overdue alert.
export const safetyCheckInContacts = pgTable(
  'safety_check_in_contacts',
  {
    id: text('id').primaryKey(),
    checkInId: text('check_in_id')
      .references(() => safetyCheckIns.id, { onDelete: 'cascade' })
      .notNull(),
    contactId: text('contact_id').references(() => emergencyContacts.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
  },
  (table) => [index('safety_check_in_contacts_check_in_id_idx').on(table.checkInId)],
);

export type SafetyCheckInContact = InferSelectModel<typeof safetyCheckInContacts>;

// Every location recorded during a check-in. Deleted when the trip ends.
export const safetyCheckInLocations = pgTable(
  'safety_check_in_locations',
  {
    id: text('id').primaryKey(),
    checkInId: text('check_in_id')
      .references(() => safetyCheckIns.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind', { enum: ['check_in', 'track'] }).notNull(),
    latitude: real('latitude').notNull(),
    longitude: real('longitude').notNull(),
    accuracyMeters: real('accuracy_meters'),
    placeName: text('place_name'),
    note: text('note'),
    // When the phone recorded it — may be hours before it was uploaded.
    recordedAt: timestamp('recorded_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('safety_check_in_locations_check_in_recorded_idx').on(table.checkInId, table.recordedAt),
  ],
);

export type SafetyCheckInLocation = InferSelectModel<typeof safetyCheckInLocations>;

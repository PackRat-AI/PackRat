import { openapi } from '@elysiajs/openapi';
import { isObject } from '@packrat/guards';
import { Elysia } from 'elysia';
import type { ZodSchema } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

const EXCLUDED_OPENAPI_PATH_PATTERNS = Object.freeze([
  /^\/api\/admin(\/|$)/,
  /^\/api\/catalog\/etl(\/|$)/,
  /backfill/i,
] as const);

export function isExcludedOpenApiPath(path: string): boolean {
  return EXCLUDED_OPENAPI_PATH_PATTERNS.some((pattern) => pattern.test(path));
}

function stripExcludedOpenApiPaths(doc: unknown): unknown {
  if (!isObject(doc) || !('paths' in doc)) return doc;
  // safe-cast: narrowed to non-null object containing `paths` above; narrows to read/replace OpenAPI paths & tags
  const record = doc as {
    paths?: Record<string, unknown>;
    tags?: Array<{ name?: string }>;
  };
  if (!isObject(record.paths)) return doc;

  const filteredPaths: Record<string, unknown> = {};
  for (const [path, operations] of Object.entries(record.paths)) {
    if (!isExcludedOpenApiPath(path)) {
      filteredPaths[path] = operations;
    }
  }
  const filteredTags = Array.isArray(record.tags)
    ? record.tags.filter((tag) => tag?.name !== 'Admin')
    : record.tags;
  return { ...record, paths: filteredPaths, ...(filteredTags ? { tags: filteredTags } : {}) };
}

/**
 * Converts a Zod schema to JSON Schema with options tuned for the OpenAPI
 * spec consumed by swift-openapi-generator:
 *  - `target: 'openApi3'` removes JSON-Schema-only constructs (e.g. `null`
 *    as a type) that the Apple generator rejects.
 *  - `$refStrategy: 'none'` inlines duplicate sub-schemas instead of
 *    emitting `#/properties/createdAt`-style internal refs, which OpenAPI
 *    forbids (refs must point to `#/components/schemas/...`).
 */
const zodToJsonSchemaForOpenApi = (schema: ZodSchema) =>
  zodToJsonSchema(schema, { target: 'openApi3', $refStrategy: 'none' });

/**
 * Shared OpenAPI plugin instance configured for the PackRat API.
 *
 * Admin and API-key-gated paths are excluded from the public schema so
 * unauthenticated clients cannot enumerate them via /doc or /scalar.
 *
 * `mapJsonSchema.zod` lifts Zod schemas referenced via `t.Object(...)` or
 * `.body(schema)` into `components.schemas` (with `$ref` from each route),
 * which is what Apple's swift-openapi-generator needs to emit clean,
 * non-anonymous Swift type names for the iOS/macOS app client.
 */
export const packratOpenApi = new Elysia({ name: 'packrat-openapi' })
  .onAfterHandle({ as: 'scoped' }, ({ path, response }) => {
    if (path !== '/doc') return response;
    return stripExcludedOpenApiPaths(response);
  })
  .use(
    openapi({
      path: '/scalar',
      specPath: '/doc',
      mapJsonSchema: {
        zod: zodToJsonSchemaForOpenApi,
      },
      exclude: {
        paths: [...EXCLUDED_OPENAPI_PATH_PATTERNS],
      },
      documentation: {
        openapi: '3.1.0',
        info: {
          title: 'PackRat API',
          version: '1.0.0',
          description:
            'PackRat is a comprehensive outdoor adventure planning platform that helps users organize and manage their packing lists for trips.',
          contact: {
            name: 'PackRat Support',
            email: 'support@packratai.com',
            url: 'https://packratai.com',
          },
          license: {
            name: 'MIT',
            url: 'https://opensource.org/licenses/MIT',
          },
        },
        servers: [
          { url: 'https://api.packratai.com', description: 'Production server' },
          { url: 'https://api-dev.packratai.com', description: 'Staging server' },
          { url: 'http://localhost:8787', description: 'Local development server' },
        ],
        components: {
          securitySchemes: {
            bearerAuth: {
              type: 'http',
              scheme: 'bearer',
              bearerFormat: 'JWT',
              description: 'JWT token obtained from /api/auth/login or /api/auth/refresh endpoints',
            },
            apiKey: {
              type: 'apiKey',
              in: 'header',
              name: 'X-API-Key',
              description: 'Server-to-server API key for machine clients',
            },
          },
        },
        tags: [
          { name: 'Authentication', description: 'User authentication and authorization' },
          { name: 'Users', description: 'User profile and account management' },
          { name: 'Packs', description: 'Pack creation, management, and sharing' },
          { name: 'Pack Items', description: 'Manage items within packs' },
          { name: 'Pack Templates', description: 'Pre-built pack templates for common activities' },
          {
            name: 'Catalog',
            description: 'Product catalog with gear information and recommendations',
          },
          { name: 'Guides', description: 'Adventure guides and location information' },
          { name: 'Search', description: 'Search functionality across the platform' },
          { name: 'Weather', description: 'Weather information for trip planning' },
          { name: 'Chat', description: 'AI-powered chat assistant for trip planning' },
          { name: 'Trips', description: 'Trip planning and itineraries' },
          { name: 'Feed', description: 'Social feed, posts and comments' },
          { name: 'Trail Conditions', description: 'User-reported trail conditions' },
          { name: 'Wildlife', description: 'Wildlife identification' },
          { name: 'Admin', description: 'Administrative endpoints (restricted access)' },
          { name: 'Upload', description: 'File upload and media management' },
        ],
      },
    }),
  );

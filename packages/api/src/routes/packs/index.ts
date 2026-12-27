import { createDb } from '@packrat/api/db';
import { adminAuthPlugin, authPlugin } from '@packrat/api/middleware/auth';
import { ImageDetectionService, PackService } from '@packrat/api/services';
import { applyPackTemplate } from '@packrat/api/services/applyPackTemplateService';
import { duplicatePack } from '@packrat/api/services/duplicatePackService';
import { generateEmbedding } from '@packrat/api/services/embeddingService';
import { ownsGear } from '@packrat/api/services/gearService';
import { isImageReferenced } from '@packrat/api/services/imageReferenceService';
import { listExplorePacks, PACK_ITEM_LIST_COLUMNS } from '@packrat/api/services/packListService';
import { getPublicPack } from '@packrat/api/services/publicPackService';
import {
  canEditPackItems,
  canReadPack,
  getPackAccess,
  getPackRole,
  recordPackChange,
} from '@packrat/api/services/sharedPacks/access';
import {
  computePackBreakdown,
  computePacksWeights,
  computePackWeights,
} from '@packrat/api/utils/compute-pack';
import { getPackDetails } from '@packrat/api/utils/DbUtils';
import { getEmbeddingText } from '@packrat/api/utils/embeddingHelper';
import { getEnv } from '@packrat/api/utils/env-validation';
import { getPresignedUrl } from '@packrat/api/utils/getPresignedUrl';
import { captureApiException } from '@packrat/api/utils/sentry';
import { PACK_CATEGORIES } from '@packrat/constants';
import {
  catalogItems,
  type NewPack,
  type NewPackItem,
  type PackWithItems,
  packItems,
  packs,
  packWeightHistory,
} from '@packrat/db/schema';
import { AnalyzeImageRequestSchema } from '@packrat/schemas/imageDetection';
import {
  AddPackItemBodySchema,
  CreatePackBodySchema,
  CreatePackWeightHistoryBodySchema,
  GapAnalysisRequestSchema,
  PackItemSchema,
  PackWithWeightsSchema,
  PublicPackSchema,
  UpdatePackItemRequestSchema,
  UpdatePackRequestSchema,
} from '@packrat/schemas/packs';
import { ErrorResponseSchema } from '@packrat/schemas/shared';
import { normalize, parseWeightUnit } from '@packrat/units';
import { safeJsonStringify } from '@packrat/utils';
import {
  type AnyColumn,
  and,
  cosineDistance,
  eq,
  getTableColumns,
  isNotNull,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { Elysia, NotFoundError, status } from 'elysia';
import { z } from 'zod';

// Drop packItems.embedding (1536-dim) from list payloads.
type PackItemEmbeddingParams = {
  value: string;
  env: ReturnType<typeof getEnv>;
};

async function generatePackItemEmbedding({
  value,
  env,
}: PackItemEmbeddingParams): Promise<number[] | null> {
  try {
    return await generateEmbedding({
      openAiApiKey: env.OPENAI_API_KEY,
      value,
      provider: env.AI_PROVIDER,
      cloudflareAccountId: env.CLOUDFLARE_ACCOUNT_ID,
      cloudflareGatewayId: env.CLOUDFLARE_AI_GATEWAY_ID,
      cloudflareApiToken: env.CLOUDFLARE_API_TOKEN,
      cloudflareAiBinding: env.AI,
    });
  } catch (error) {
    console.warn('pack_items.embedding.fallback', {
      error: error instanceof Error ? error.message : 'Unknown embedding error',
    });
    return null;
  }
}

export const packsRoutes = new Elysia({ prefix: '/packs' })
  .model({
    'packs.AddPackItemBody': AddPackItemBodySchema,
    'packs.AnalyzeImageRequest': AnalyzeImageRequestSchema,
    'packs.CreatePackBody': CreatePackBodySchema,
    'packs.CreatePackWeightHistoryBody': CreatePackWeightHistoryBodySchema,
    'packs.ErrorResponse': ErrorResponseSchema,
    'packs.GapAnalysisRequest': GapAnalysisRequestSchema,
    'packs.PackItem': PackItemSchema,
    'packs.PackWithWeights': PackWithWeightsSchema,
    'packs.UpdatePackItemRequest': UpdatePackItemRequestSchema,
    'packs.UpdatePackRequest': UpdatePackRequestSchema,
  })
  .use(authPlugin)
  .use(adminAuthPlugin)

  // public-route: shared pack links on packratai.com; returns public, non-deleted packs only
  .get(
    '/public/:packId',
    async ({ params, set }) => {
      const pack = await getPublicPack({ packId: params.packId });
      if (!pack) return status(404, { error: 'Pack not found' });
      // A pack made private must stop showing promptly.
      set.headers['cache-control'] = 'public, max-age=60';
      return pack;
    },
    {
      params: z.object({ packId: z.string().min(1).max(64) }),
      response: { 200: PublicPackSchema, 404: z.object({ error: z.string() }) },
      detail: { tags: ['Packs'], summary: 'Get a shared pack for its public page' },
    },
  )

  // List packs
  .get(
    '/',
    async ({ query, user }) => {
      const includePublic = Number(query.includePublic ?? 0) === 1;
      const db = createDb();

      // `deleted` must be filtered on BOTH branches. It used to hang off the
      // includePublic branch only, so the default (owned-only) path returned
      // soft-deleted packs. The Expo client masked it via Legend State's
      // `fieldDeleted` tombstone handling; the Swift client has no equivalent
      // and rendered them.
      const where = and(
        includePublic
          ? or(eq(packs.userId, user.userId), eq(packs.isPublic, true))
          : eq(packs.userId, user.userId),
        eq(packs.deleted, false),
      );

      // Drop packItems.embedding (1536-dim) from list payload. Mobile hot
      // path — 5 packs × 20 items × ~6KB embedding = 600KB minimum DB→Worker
      // bytes per call. Wire-shape was already clean (PackItemSchema doesn't
      // declare embedding so Zod strips downstream), but the bytes were still
      // crossing the wire from Neon.

      const result = await db.tag('packs.list').query.packs.findMany({
        where,
        with: {
          // Filter deleted items on both branches too — the owned-only path
          // previously shipped tombstoned items and let clients count them.
          items: { columns: PACK_ITEM_LIST_COLUMNS, where: eq(packItems.deleted, false) },
        },
      });

      return z.array(PackWithWeightsSchema).parse(computePacksWeights({ packs: result }));
    },
    {
      query: z.object({
        // Handler defaults this to 0; keep schema truly optional for clients.
        includePublic: z.coerce.number().int().min(0).max(1).optional(),
      }),
      response: { 200: z.array(PackWithWeightsSchema) },
      isAuthenticated: true,
      detail: { tags: ['Packs'], summary: 'List user packs', security: [{ bearerAuth: [] }] },
    },
  )

  // Explore: other people's public packs, newest first. The caller's own packs
  // (public or private) live in My Packs and are never listed here.
  .get(
    '/explore',
    async ({ query, user }) => {
      const result = await listExplorePacks({
        viewerId: user.userId,
        search: query.search,
        category: query.category,
        limit: query.limit,
        offset: query.offset,
      });
      return z.array(PackWithWeightsSchema).parse(computePacksWeights({ packs: result }));
    },
    {
      query: z.object({
        search: z.string().max(200).optional(),
        category: z.enum(PACK_CATEGORIES).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
        offset: z.coerce.number().int().min(0).optional(),
      }),
      response: { 200: z.array(PackWithWeightsSchema) },
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: "List other people's public packs",
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Duplicate a public pack (or one's own) into a new private pack the caller owns.
  .post(
    '/:packId/duplicate',
    async ({ params, body, user }) => {
      const result = await duplicatePack({
        sourcePackId: params.packId,
        newPackId: body.id,
        userId: user.userId,
      });
      if (!result.ok) {
        return result.reason === 'not_found'
          ? status(404, { error: 'Pack not found' })
          : status(409, { error: 'Pack id already in use' });
      }

      const db = createDb();
      const pack = await db.tag('packs.duplicate.read').query.packs.findFirst({
        where: eq(packs.id, result.packId),
        with: {
          items: { columns: PACK_ITEM_LIST_COLUMNS, where: eq(packItems.deleted, false) },
        },
      });
      if (!pack) return status(404, { error: 'Pack not found' });
      return status(
        result.created ? 201 : 200,
        PackWithWeightsSchema.parse(computePackWeights({ pack })),
      );
    },
    {
      params: z.object({ packId: z.string() }),
      body: z.object({ id: z.string().min(1) }),
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: 'Duplicate a pack into My Packs',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Create pack
  .post(
    '/',
    async ({ body, user }) => {
      const db = createDb();
      try {
        const data = body;

        // Zod validates all fields at runtime; cast through the Standard Schema
        // inference gap so drizzle's insert accepts the values.
        //
        // `id` is client-supplied, so the same create can arrive twice: the offline
        // outbox replays queued writes, and a retried request is indistinguishable
        // from a new one. Without a conflict clause the second attempt raised a
        // primary-key violation, surfaced as a 500, and the client marked the write
        // permanently failed. Ignoring the conflict makes the replay a no-op instead.
        const [newPack] = await db
          .tag('packs.create')
          .insert(packs)
          .values({
            id: data.id,
            userId: user.userId,
            name: data.name,
            description: data.description ?? null,
            category: data.category,
            isPublic: data.isPublic ?? false,
            image: data.image ?? null,
            tags: data.tags ?? null,
            localCreatedAt: new Date(data.localCreatedAt as string),
            localUpdatedAt: new Date(data.localUpdatedAt as string),
          } as typeof packs.$inferInsert)
          .onConflictDoNothing({ target: packs.id })
          .returning();

        if (newPack) {
          const packWithItems: PackWithItems = { ...newPack, items: [] };
          return PackWithWeightsSchema.parse(computePackWeights({ pack: packWithItems }));
        }

        // The id already exists. Return the caller's own pack so a replayed create is
        // idempotent, scoping the read by `userId` so a guessed id can neither
        // overwrite nor disclose someone else's pack.
        const existingPack: PackWithItems | undefined = await db
          .tag('packs.createConflict')
          .query.packs.findFirst({
            where: and(eq(packs.id, data.id), eq(packs.userId, user.userId)),
            with: { items: true },
          });

        if (!existingPack) return status(409, { error: 'Pack id already exists' });

        return PackWithWeightsSchema.parse(computePackWeights({ pack: existingPack }));
      } catch (error) {
        captureApiException({ error, operation: 'packs.create' });
        return status(500, { error: 'Failed to create pack' });
      }
    },
    {
      body: 'packs.CreatePackBody',
      response: {
        200: 'packs.PackWithWeights',
        400: 'packs.ErrorResponse',
        409: 'packs.ErrorResponse',
        500: 'packs.ErrorResponse',
      },
      isAuthenticated: true,
      detail: { tags: ['Packs'], summary: 'Create new pack', security: [{ bearerAuth: [] }] },
    },
  )

  // Weight history
  .get(
    '/weight-history',
    async ({ user }) => {
      const db = createDb();
      const histories = await db.tag('packs.weightHistory').query.packWeightHistory.findMany({
        where: eq(packWeightHistory.userId, user.userId),
      });

      return histories.map((history) => ({
        ...history,
        updatedAt: history.createdAt,
      }));
    },
    {
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: 'Get user weight history',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Generate packs (admin only)
  .post(
    '/generate-packs',
    async ({ body, user }) => {
      const packService = new PackService(user.userId);
      return packService.generatePacks({ count: body.count });
    },
    {
      body: z.object({ count: z.number().int().positive().default(1) }),
      isAdmin: true,
      detail: {
        tags: ['Packs'],
        summary: 'Generate sample packs (Admin only)',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Analyze image
  .post(
    '/analyze-image',
    async ({ body, user }) => {
      try {
        const { image, matchLimit } = body;

        if (!image) {
          return status(400, { error: 'image is required' });
        }

        if (!image.startsWith(`${user.userId}-`)) {
          return status(403, { error: 'Unauthorized' });
        }

        const { PACKRAT_BUCKET_R2_BUCKET_NAME, PACKRAT_BUCKET } = getEnv();
        const { GetObjectCommand } = await import('@aws-sdk/client-s3');
        const command = new GetObjectCommand({
          Bucket: PACKRAT_BUCKET_R2_BUCKET_NAME,
          Key: image,
        });
        const imageUrl = await getPresignedUrl({
          command,
          signOptions: { expiresIn: 3600 },
        });

        const imageDetectionService = new ImageDetectionService();
        const result = await imageDetectionService.detectAndMatchItems({ imageUrl, matchLimit });

        await PACKRAT_BUCKET.delete(image);

        return result;
      } catch (error) {
        if (error instanceof Error) {
          if (
            error.message.includes('Invalid image') ||
            error.message.includes('Unsupported image format') ||
            error.message.includes('Image too large')
          ) {
            return status(400, { error: error.message });
          }
        }
        captureApiException({
          error: error,
          operation: 'packs.analyzeImage',
          tags: { feature: 'packs' },
          extra: { httpStatus: 500, errorCode: 'PACKS_ANALYZE_IMAGE_ERROR' },
        });
        return status(500, { error: 'Failed to analyze image' });
      }
    },
    {
      body: 'packs.AnalyzeImageRequest',
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: 'Analyze image to detect gear items',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Get pack by ID
  .get(
    '/:packId',
    async ({ params, user }) => {
      const db = createDb();
      // Drop packItems.embedding (1536-dim). Wire-shape was already clean via
      // Zod strip (PackWithWeightsSchema doesn't declare embedding); this
      // closes the DB→Worker egress + compute leak on the detail endpoint.
      // Same pattern as the list endpoint above — the audit missed this
      // callsite; folded in here for parity.
      const pack = await db.tag('packs.getById').query.packs.findFirst({
        where: and(eq(packs.id, params.packId), eq(packs.deleted, false)),
        with: {
          items: {
            columns: {
              id: true,
              name: true,
              description: true,
              weight: true,
              weightUnit: true,
              quantity: true,
              category: true,
              consumable: true,
              worn: true,
              image: true,
              notes: true,
              packId: true,
              catalogItemId: true,
              userId: true,
              deleted: true,
              isAIGenerated: true,
              templateItemId: true,
              gearItemId: true,
              createdAt: true,
              updatedAt: true,
            },
            where: eq(packItems.deleted, false),
          },
        },
      });

      // Someone else's private pack reads as missing, not forbidden, so a shared
      // link to a pack made private gives nothing away about it. Members of a
      // shared pack read it like the owner.
      if (!pack) return status(404, { error: 'Pack not found' });
      if (!pack.isPublic) {
        const role = await getPackRole({
          packId: pack.id,
          ownerId: pack.userId,
          userId: user.userId,
        });
        if (!canReadPack({ role, isPublic: pack.isPublic })) {
          return status(404, { error: 'Pack not found' });
        }
      }
      return PackWithWeightsSchema.parse(computePackWeights({ pack }));
    },
    {
      params: z.object({ packId: z.string() }),
      response: { 200: 'packs.PackWithWeights', 404: 'packs.ErrorResponse' },
      isAuthenticated: true,
      detail: { tags: ['Packs'], summary: 'Get pack by ID', security: [{ bearerAuth: [] }] },
    },
  )

  // Weight breakdown — total/base/worn/consumable + per-category aggregation.
  // Edge apps were computing this by walking pack.items locally; centralising
  // here keeps MCP/CLI tools as one-line passthroughs. Matches the
  // owner-or-public access pattern used by GET /:packId/items.
  .get(
    '/:packId/weight-breakdown',
    async ({ params, user }) => {
      const db = createDb();
      try {
        // Minimal projection: only what computePackBreakdown reads.
        // `name` is required — `byCategory[].items[]` carries a `label`
        // formatted as `<name> (<weight><unit> × <quantity>)`; without it,
        // every entry renders as `undefined (1200g × 1)`.
        // `id` is required so each breakdown entry carries the pack-item id
        // that `packrat_similar_pack_items` takes — a caller that spots the
        // heaviest item here can then look up lighter replacements for it.
        const pack = await db.tag('packs.getById').query.packs.findFirst({
          where: and(eq(packs.id, params.packId), eq(packs.deleted, false)),
          with: {
            items: {
              columns: {
                id: true,
                name: true,
                weight: true,
                weightUnit: true,
                category: true,
                quantity: true,
                worn: true,
                consumable: true,
              },
              where: eq(packItems.deleted, false),
            },
          },
        });
        if (!pack) return status(404, { error: 'Pack not found' });
        const role = pack.isPublic
          ? null
          : await getPackRole({ packId: pack.id, ownerId: pack.userId, userId: user.userId });
        if (!canReadPack({ role, isPublic: pack.isPublic })) {
          return status(403, { error: 'Unauthorized' });
        }
        return computePackBreakdown(pack);
      } catch (error) {
        captureApiException({
          error: error,
          operation: 'packs.weightBreakdown',
          tags: { feature: 'packs' },
          extra: {
            packId: params.packId,
            httpStatus: 500,
            errorCode: 'PACKS_WEIGHT_BREAKDOWN_ERROR',
          },
        });
        return status(500, { error: 'Failed to compute breakdown' });
      }
    },
    {
      params: z.object({ packId: z.string() }),
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: 'Per-category weight breakdown',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Update pack
  .put(
    '/:packId',
    async ({ params, body, user }) => {
      const db = createDb();
      try {
        const data = body;

        const updateData: Partial<NewPack> = {};
        if ('name' in data && data.name !== undefined) updateData.name = data.name;
        if ('description' in data) updateData.description = data.description;
        if ('category' in data) updateData.category = data.category as NewPack['category'];
        if ('isPublic' in data) updateData.isPublic = data.isPublic;
        if ('image' in data) updateData.image = data.image;
        if ('tags' in data) updateData.tags = data.tags;
        if ('deleted' in data) updateData.deleted = data.deleted;
        if ('localUpdatedAt' in data && data.localUpdatedAt)
          updateData.localUpdatedAt = new Date(data.localUpdatedAt);

        updateData.updatedAt = new Date();
        updateData.lastChangedByUserId = user.userId;

        await db
          .tag('packs.update')
          .update(packs)
          .set(updateData)
          .where(and(eq(packs.id, params.packId), eq(packs.userId, user.userId)));

        const updatedPack: PackWithItems | undefined = await db
          .tag('packs.getById')
          .query.packs.findFirst({
            where: and(eq(packs.id, params.packId), eq(packs.userId, user.userId)),
            with: { items: true },
          });

        if (!updatedPack) return status(404, { error: 'Pack not found' });
        return computePackWeights({ pack: updatedPack });
      } catch (error) {
        captureApiException({
          error: error,
          operation: 'packs.update',
          tags: { feature: 'packs' },
          extra: {
            packId: params.packId,
            userId: user.userId,
            httpStatus: 500,
            errorCode: 'PACKS_UPDATE_ERROR',
          },
        });
        return status(500, { error: 'Failed to update pack' });
      }
    },
    {
      params: z.object({ packId: z.string() }),
      body: UpdatePackRequestSchema.extend({
        localUpdatedAt: z.string().datetime().optional(),
      }),
      isAuthenticated: true,
      detail: { tags: ['Packs'], summary: 'Update pack', security: [{ bearerAuth: [] }] },
    },
  )

  // Delete pack
  .delete(
    '/:packId',
    async ({ params, user }) => {
      const db = createDb();

      const pack = await db.tag('packs.getById').query.packs.findFirst({
        where: and(eq(packs.id, params.packId), eq(packs.userId, user.userId)),
      });

      if (!pack) return status(404, { error: 'Pack not found' });

      await db
        .tag('packs.delete')
        .delete(packs)
        .where(and(eq(packs.id, params.packId), eq(packs.userId, user.userId)));
      return { success: true };
    },
    {
      params: z.object({ packId: z.string() }),
      isAuthenticated: true,
      detail: { tags: ['Packs'], summary: 'Delete pack', security: [{ bearerAuth: [] }] },
    },
  )

  // Item suggestions
  .post(
    '/:packId/item-suggestions',
    async ({ params, body }) => {
      const db = createDb();
      const { existingCatalogItemIds } = body;

      const pack = await getPackDetails({ packId: params.packId });
      if (!pack) return status(404, { error: 'Pack not found' });

      const existingEmbeddings = pack.items
        .map((item) => item.embedding)
        .filter((e): e is number[] => Array.isArray(e) && e.length > 0);

      if (existingEmbeddings.length === 0) {
        return status(400, { error: 'No embeddings found for existing items' });
      }

      const firstEmbedding = existingEmbeddings[0];
      if (!firstEmbedding) return status(400, { error: 'No valid embeddings found' });

      const avgEmbedding = firstEmbedding.map(
        (_, i) =>
          existingEmbeddings.reduce((sum, emb) => sum + (emb?.[i] ?? 0), 0) /
          existingEmbeddings.length,
      );

      // HNSW-eligible: ORDER BY raw distance ASC. See catalogService.vectorSearch
      // for the full rationale on why `1 - (...)` wrapping defeats HNSW.
      const distance = cosineDistance(catalogItems.embedding, avgEmbedding);
      const similarity = sql<number>`1 - (${distance})`;
      const whereConditions: SQL[] = [sql`${distance} < 0.9`];
      if (existingCatalogItemIds.length > 0) {
        whereConditions.push(notInArray(catalogItems.id, existingCatalogItemIds));
      }

      const similarItems = await db
        .tag('packs.getSimilarItems')
        .select({
          id: catalogItems.id,
          name: catalogItems.name,
          images: catalogItems.images,
          categories: catalogItems.categories,
          weight: catalogItems.weight,
          weightUnit: catalogItems.weightUnit,
          similarity,
        })
        .from(catalogItems)
        .where(and(...whereConditions))
        .orderBy(distance)
        .limit(5);

      return similarItems;
    },
    {
      params: z.object({ packId: z.string() }),
      body: z.object({ existingCatalogItemIds: z.array(z.number()) }),
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: 'Get item suggestions for pack',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Weight history entry
  .post(
    '/:packId/weight-history',
    async ({ params, body, user }) => {
      const db = createDb();
      try {
        const data = body;
        const packWeightHistoryEntry = await db
          .tag('packs.insertWeightHistory')
          .insert(packWeightHistory)
          .values({
            id: data.id,
            packId: params.packId,
            userId: user.userId,
            weight: data.weight,
            localCreatedAt: new Date(data.localCreatedAt),
          })
          .returning();

        return packWeightHistoryEntry.map((entry) => ({
          ...entry,
          updatedAt: entry.createdAt,
        }));
      } catch (error) {
        captureApiException({
          error: error,
          operation: 'packs.createWeightHistory',
          tags: { feature: 'packs' },
          extra: {
            packId: params.packId,
            userId: user.userId,
            httpStatus: 500,
            errorCode: 'PACKS_WEIGHT_HISTORY_ERROR',
          },
        });
        return status(500, { error: 'Failed to create weight history entry' });
      }
    },
    {
      params: z.object({ packId: z.string() }),
      body: 'packs.CreatePackWeightHistoryBody',
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: 'Create pack weight history entry',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Gap analysis
  .post(
    '/:packId/gap-analysis',
    async ({ params, body, user }) => {
      const { WeatherService } = await import('@packrat/api/services/weatherService');
      const weatherService = new WeatherService();

      try {
        const { destination, tripType, duration, startDate, endDate } = body ?? {};

        const packDetails = await getPackDetails({ packId: params.packId });
        if (!packDetails) return status(404, { error: 'Pack not found' });

        const pack = computePackWeights({ pack: packDetails });

        if (pack.userId !== user.userId) {
          return status(403, { error: 'Forbidden' });
        }

        if (!pack.items || pack.items.length === 0) {
          return status(400, { error: 'Pack has no items to analyze' });
        }

        let weatherContext = '';
        if (destination) {
          try {
            const weatherResult = await weatherService.getWeatherForLocation({
              location: destination,
            });
            weatherContext = `Current weather in ${destination}: ${safeJsonStringify(weatherResult)}`;
          } catch (error) {
            console.warn('Weather lookup failed:', error);
          }
        }

        const gapAnalysisPrompt = `
You are analyzing a hiking pack for gear gaps. Based on the pack contents and context, identify missing items that could improve safety, comfort, or preparedness.

Pack Details:
- Name: ${pack.name}
- Category: ${pack.category || 'General'}
- Description: ${pack.description || 'No description'}
- Tags: ${pack.tags?.join(', ') || 'None'}
- Total Weight: ${pack.totalWeight || 0}g
- Base Weight: ${pack.baseWeight || 0}g
- Item Count: ${pack.items.length}

Trip Context:
- Destination: ${destination || 'Not specified'}
- Trip Type: ${tripType || 'Not specified'}
- Duration: ${duration || 'Not specified'}
- Start Date: ${startDate || 'Not specified'}
- End Date: ${endDate || 'Not specified'}

${weatherContext}

Current Items in Pack:
${pack.items
  .map(
    (item) =>
      `- ${item.name} (${item.category || 'Uncategorized'}, ${item.weight}g, qty: ${item.quantity}${item.worn ? ', worn' : ''}${item.consumable ? ', consumable' : ''})`,
  )
  .join('\n')}

Categories represented: ${Array.from(new Set(pack.items.map((item) => item.category).filter(Boolean))).join(', ')}

Analyze this pack and return a JSON response with the following structure:
{
  "gaps": [
    {
      "suggestion": "Item name",
      "reason": "Detailed explanation of why this item is recommended",
      "consumable": true|false,
      "worn": true|false,
      "priority": "must-have|nice-to-have|optional"
    }
  ],
  "summary": "Brief overall assessment of the pack's preparedness"
}

Limit to maximum 6 recommendations, prioritizing the most important gaps. Only suggest items that are truly missing or inadequate for the described conditions.`;

        const { createAIProvider } = await import('@packrat/api/utils/ai/provider');
        const { generateObject } = await import('ai');
        const { DEFAULT_MODELS } = await import('@packrat/api/utils/ai/models');

        const {
          AI_PROVIDER,
          OPENAI_API_KEY,
          CLOUDFLARE_ACCOUNT_ID,
          CLOUDFLARE_AI_GATEWAY_ID,
          CLOUDFLARE_API_TOKEN,
          AI,
        } = getEnv();

        const aiProvider = createAIProvider({
          openAiApiKey: OPENAI_API_KEY,
          provider: AI_PROVIDER,
          cloudflareAccountId: CLOUDFLARE_ACCOUNT_ID,
          cloudflareGatewayId: CLOUDFLARE_AI_GATEWAY_ID,
          cloudflareApiToken: CLOUDFLARE_API_TOKEN,
          cloudflareAiBinding: AI,
        });

        if (!aiProvider) return status(500, { error: 'AI provider not configured' });

        const result = await generateObject({
          model: aiProvider(DEFAULT_MODELS.OPENAI_CHAT),
          prompt: gapAnalysisPrompt,
          schema: z.object({
            gaps: z.array(
              z.object({
                suggestion: z.string(),
                reason: z.string(),
                consumable: z.boolean(),
                worn: z.boolean(),
                priority: z.enum(['must-have', 'nice-to-have', 'optional']),
              }),
            ),
            summary: z.string(),
          }),
          temperature: 0.3,
        });

        return result.object;
      } catch (error) {
        console.error('Gap analysis error:', error);
        throw error;
      }
    },
    {
      params: z.object({ packId: z.string() }),
      body: GapAnalysisRequestSchema.optional(),
      isAuthenticated: true,
      detail: {
        tags: ['Packs'],
        summary: 'Analyze gear gaps in pack',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Pack items
  .get(
    '/:packId/items',
    async ({ params, user }) => {
      const db = createDb();

      const pack = await db.tag('packs.getById').query.packs.findFirst({
        where: and(eq(packs.id, params.packId), eq(packs.deleted, false)),
        columns: { id: true, userId: true, isPublic: true },
      });

      if (!pack) return status(404, { error: 'Pack not found' });

      const role = await getPackRole({
        packId: pack.id,
        ownerId: pack.userId,
        userId: user.userId,
      });
      if (!canReadPack({ role, isPublic: pack.isPublic })) {
        return status(403, { error: 'Unauthorized' });
      }

      // The owner and members sync deletions, so they get tombstones; a public
      // reader only sees live items.
      const conditions = [eq(packItems.packId, params.packId)];
      if (role === null) {
        conditions.push(eq(packItems.deleted, false));
      }

      // Worst single endpoint pre-projection — packItems with embedding +
      // FULL catalogItem (embedding + fat JSONB) for each item. Pack with 20
      // items = 2 MB+ per call. No response Zod schema on this route (spreads
      // `...item` below at .map), so any column missing from these whitelists
      // leaks to mobile as undefined — enumerate every packItems column
      // explicitly except embedding, and a list-friendly catalogItem subset.
      const items = await db.tag('packs.listItems').query.packItems.findMany({
        where: and(...conditions),
        columns: {
          id: true,
          name: true,
          description: true,
          weight: true,
          weightUnit: true,
          quantity: true,
          category: true,
          consumable: true,
          worn: true,
          image: true,
          notes: true,
          packId: true,
          catalogItemId: true,
          userId: true,
          deleted: true,
          isAIGenerated: true,
          templateItemId: true,
          gearItemId: true,
          createdAt: true,
          updatedAt: true,
        },
        with: {
          catalogItem: {
            columns: {
              id: true,
              name: true,
              brand: true,
              weight: true,
              weightUnit: true,
              images: true,
              categories: true,
              productUrl: true,
              sku: true,
              price: true,
              ratingValue: true,
            },
          },
        },
      });

      return items.map((item) => ({
        ...item,
        consumable: item.consumable ?? false,
        worn: item.worn ?? false,
        deleted: item.deleted ?? false,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      }));
    },
    {
      params: z.object({ packId: z.string() }),
      isAuthenticated: true,
      detail: { tags: ['Pack Items'], summary: 'Get pack items', security: [{ bearerAuth: [] }] },
    },
  )

  // Add item
  .post(
    '/:packId/items',
    async ({ params, body, user }) => {
      const db = createDb();
      const packId = params.packId;
      const data = body;
      const env = getEnv();
      const itemId = data.id;

      // The owner and editors add items; viewers and strangers cannot.
      const access = await getPackAccess({ packId, userId: user.userId });
      if (!access || !canReadPack({ role: access.role, isPublic: access.pack.isPublic })) {
        return status(404, { error: 'Pack not found' });
      }
      if (!canEditPackItems(access.role)) return status(403, { error: 'Forbidden' });
      if (
        data.gearItemId &&
        !(await ownsGear({ userId: user.userId, gearItemId: data.gearItemId }))
      ) {
        return status(404, { error: 'Gear item not found' });
      }

      const embeddingText = getEmbeddingText({ item: data });
      const embedding = await generatePackItemEmbedding({ value: embeddingText, env });

      const [newItem] = await db
        .tag('packs.addItem')
        .insert(packItems)
        .values({
          id: itemId,
          packId,
          catalogItemId: data.catalogItemId ? Number(data.catalogItemId) : null,
          gearItemId: data.gearItemId ?? null,
          name: data.name,
          description: data.description,
          weight: data.weight,
          weightUnit: data.weightUnit,
          quantity: data.quantity || 1,
          category: data.category,
          consumable: data.consumable || false,
          worn: data.worn || false,
          image: data.image,
          notes: data.notes,
          userId: user.userId,
          embedding,
        } as NewPackItem) // safe-cast: object literal matches NewPackItem shape; cast required because embedding field type is narrower in the inferred type
        .returning(); // lint:allow-unprojected-fat-table reason: POST returns full newItem to client (route spreads ...newItem at 201); defer narrowing to Tier-3 #13 (response-schema split)

      await recordPackChange({ packId, userId: user.userId });

      if (!newItem) return status(400, { error: 'Failed to create item' });

      return status(201, {
        ...newItem,
        consumable: newItem.consumable ?? false,
        worn: newItem.worn ?? false,
        deleted: newItem.deleted ?? false,
        createdAt: newItem.createdAt.toISOString(),
        updatedAt: newItem.updatedAt.toISOString(),
        embedding: undefined,
        templateItemId: newItem.templateItemId ?? null,
      });
    },
    {
      params: z.object({ packId: z.string() }),
      body: 'packs.AddPackItemBody',
      isAuthenticated: true,
      detail: { tags: ['Pack Items'], summary: 'Add item to pack', security: [{ bearerAuth: [] }] },
    },
  )

  // Apply template: copy every active template item into the pack in one call
  .post(
    '/:packId/apply-template',
    async ({ params, body, user }) => {
      const result = await applyPackTemplate({
        packId: params.packId,
        templateId: body.templateId,
        userId: user.userId,
        env: getEnv(),
      });
      if (!result.ok) {
        return status(404, {
          error: result.reason === 'pack_not_found' ? 'Pack not found' : 'Template not found',
        });
      }
      return status(201, {
        items: result.items.map((item) =>
          PackItemSchema.parse({
            ...item,
            createdAt: item.createdAt.toISOString(),
            updatedAt: item.updatedAt.toISOString(),
          }),
        ),
      });
    },
    {
      params: z.object({ packId: z.string() }),
      body: z.object({ templateId: z.string().min(1) }),
      isAuthenticated: true,
      detail: {
        tags: ['Pack Items'],
        summary: "Copy a pack template's items into a pack",
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Get single item
  .get(
    '/items/:itemId',
    async ({ params, user }) => {
      const db = createDb();
      const item = await db.tag('packs.getItem').query.packItems.findFirst({
        // lint:allow-unprojected-fat-table reason: detail endpoint returns full item to client via PackItemSchema; defer narrowing to Tier-3 #13 (response-schema split)
        where: eq(packItems.id, params.itemId),
        with: { pack: true },
      });

      if (!item) throw new NotFoundError('Item not found');

      const isAuthor = item.userId === user.userId;
      const isPublic = item.pack.isPublic;
      const role =
        isAuthor || isPublic
          ? null
          : await getPackRole({
              packId: item.packId,
              ownerId: item.pack.userId,
              userId: user.userId,
            });

      if (!isAuthor && !canReadPack({ role, isPublic })) {
        return status(403, { error: 'Forbidden' });
      }

      return PackItemSchema.parse(item);
    },
    {
      params: z.object({ itemId: z.string() }),
      isAuthenticated: true,
      detail: {
        tags: ['Pack Items'],
        summary: 'Get pack item by ID',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Update item
  .patch(
    '/items/:itemId',
    async ({ params, body, user }) => {
      const db = createDb();
      const itemId = params.itemId;
      const data = body;
      const env = getEnv();

      const existingItem = await db.tag('packs.getItem').query.packItems.findFirst({
        // lint:allow-unprojected-fat-table reason: PATCH path reads existingItem for getEmbeddingText diff (needs name/description/etc.); defer to pivot migration where embedding regen source can be sourced explicitly
        where: eq(packItems.id, itemId),
      });

      if (!existingItem) throw new NotFoundError('Pack item not found');

      // Anyone who can edit the pack's items may change this one, whoever added it.
      const access = await getPackAccess({ packId: existingItem.packId, userId: user.userId });
      if (!access || !canEditPackItems(access.role)) {
        throw new NotFoundError('Pack item not found');
      }
      if (
        data.gearItemId &&
        !(await ownsGear({ userId: user.userId, gearItemId: data.gearItemId }))
      ) {
        throw new NotFoundError('Gear item not found');
      }

      const newEmbeddingText = getEmbeddingText({ item: data, existingItem });
      const oldEmbeddingText = getEmbeddingText({ item: existingItem });

      const updateData: Partial<typeof packItems.$inferInsert> = {};
      if ('name' in data) updateData.name = data.name;
      if ('description' in data) updateData.description = data.description;
      if ('weight' in data) updateData.weight = data.weight;
      if ('weightUnit' in data) updateData.weightUnit = data.weightUnit;
      if ('quantity' in data) updateData.quantity = data.quantity;
      if ('category' in data) updateData.category = data.category;
      if ('consumable' in data) updateData.consumable = data.consumable;
      if ('worn' in data) updateData.worn = data.worn;
      if ('image' in data) updateData.image = data.image;
      if ('notes' in data) updateData.notes = data.notes;
      if ('gearItemId' in data) updateData.gearItemId = data.gearItemId ?? null;
      if ('deleted' in data) updateData.deleted = data.deleted;

      if (newEmbeddingText !== oldEmbeddingText) {
        updateData.embedding = await generatePackItemEmbedding({ value: newEmbeddingText, env });
      }

      updateData.updatedAt = new Date();

      // Delete old image from R2 if changing image
      if ('image' in data) {
        try {
          const item = await db.tag('packs.getItem').query.packItems.findFirst({
            // lint:allow-unprojected-fat-table reason: image-cleanup helper reads only .image; could narrow to columns: { image: true } in Tier-2 cleanup pass
            where: eq(packItems.id, itemId),
          });
          const oldImage = item?.image ?? null;
          // Pack items, gear and shopping items share image keys, so only drop
          // an image no other row still points at.
          const stillReferenced =
            oldImage !== null &&
            (oldImage === data.image ||
              (await isImageReferenced({ image: oldImage, exceptPackItemId: itemId })));
          if (oldImage && !stillReferenced) {
            const { PACKRAT_BUCKET } = getEnv();
            await PACKRAT_BUCKET.delete(oldImage);
          }
        } catch (error) {
          console.error('Error deleting old image from R2:', error);
        }
      }

      const [updatedItem] = await db
        .tag('packs.updateItem')
        .update(packItems)
        .set(updateData)
        .where(eq(packItems.id, itemId))
        .returning(); // lint:allow-unprojected-fat-table reason: PATCH returns full updatedItem to client via PackItemSchema; defer narrowing to Tier-3 #13 (response-schema split)

      if (!updatedItem) throw new NotFoundError('Pack item not found');

      await recordPackChange({ packId: updatedItem.packId, userId: user.userId });

      updatedItem.embedding = null;
      return PackItemSchema.parse(updatedItem);
    },
    {
      params: z.object({ itemId: z.string() }),
      body: 'packs.UpdatePackItemRequest',
      response: { 200: 'packs.PackItem', 500: 'packs.ErrorResponse' },
      isAuthenticated: true,
      detail: {
        tags: ['Pack Items'],
        summary: 'Update pack item',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Delete item
  .delete(
    '/items/:itemId',
    async ({ params, user }) => {
      const db = createDb();
      const itemId = params.itemId;

      const item = await db.tag('packs.getItem').query.packItems.findFirst({
        columns: { id: true, packId: true },
        where: eq(packItems.id, itemId),
      });

      if (!item) return status(404, { error: 'Pack item not found' });

      const access = await getPackAccess({ packId: item.packId, userId: user.userId });
      if (!access || !canEditPackItems(access.role)) {
        return status(404, { error: 'Pack item not found' });
      }

      const packId = item.packId;
      // Soft delete: members' item lists include deleted rows so their copies
      // sync the removal, and the owner can still restore the item.
      await db
        .tag('packs.deleteItem')
        .update(packItems)
        .set({ deleted: true, updatedAt: new Date() })
        .where(eq(packItems.id, itemId));
      await recordPackChange({ packId, userId: user.userId });

      return { success: true, itemId };
    },
    {
      params: z.object({ itemId: z.string() }),
      isAuthenticated: true,
      detail: {
        tags: ['Pack Items'],
        summary: 'Delete pack item',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // Similar items for pack item
  .get(
    '/:packId/items/:itemId/similar',
    async ({ params, query, user }) => {
      const db = createDb();
      const { itemId } = params;
      const limit = query.limit ? Number(query.limit) : 5;
      const threshold = query.threshold ? Number(query.threshold) : 0.1;
      const lighterOnly = query.lighter_only === 'true';

      const validLimit = Math.min(Math.max(limit, 1), 20);

      const sourceItem = await db.tag('packs.getItem').query.packItems.findFirst({
        // lint:allow-unprojected-fat-table reason: needs embedding column for vector ORDER BY below; defer to pivot migration (separate pack_item_embeddings table)
        where: eq(packItems.id, itemId),
        with: { pack: true },
      });

      if (!sourceItem?.embedding) {
        return status(404, { error: 'Pack item not found or has no embedding' });
      }

      if (!sourceItem.pack.isPublic) {
        const role = await getPackRole({
          packId: sourceItem.packId,
          ownerId: sourceItem.pack.userId,
          userId: user.userId,
        });
        if (!canReadPack({ role, isPublic: false })) {
          return status(403, { error: 'Access denied to private pack' });
        }
      }

      // HNSW-eligible: ORDER BY raw distance ASC. The `similarity` field is
      // preserved in the response (1 - distance) for caller compatibility.
      const catalogDistance = cosineDistance(catalogItems.embedding, sourceItem.embedding);
      const catalogSimilarity = sql<number>`1 - (${catalogDistance})`;
      const maxCatalogDistance = 1 - threshold;
      const { embedding: _catalogEmbedding, ...catalogColumns } = getTableColumns(catalogItems);

      // `lighter_only`: restrict results to items that actually weigh less
      // than the source item.
      //
      // WHY: similarity alone cannot answer "find me a lighter alternative".
      // A vector search for a 1200 g tent returns other 2-person tents — and
      // most of them are heavier (3000 g rows sat at the top of the results
      // during an OpenAI Apps review run). The caller then either presents a
      // heavier item as an upgrade or, as happened, abandons the catalog and
      // sources a figure from the open web.
      //
      // Both sides need unit normalisation before they can be compared: the
      // catalog stores g/kg/oz/lb in `weight_unit`, and so does `pack_items`.
      // Comparing the raw columns would rank 3 oz (85 g) as lighter than 10 g.
      const gramsExpr = ({ weight, unit }: { weight: AnyColumn; unit: AnyColumn }): SQL<number> =>
        sql<number>`(${weight} * CASE lower(${unit})
          WHEN 'kg' THEN 1000
          WHEN 'lb' THEN 453.59237
          WHEN 'oz' THEN 28.349523125
          ELSE 1
        END)`;
      const catalogGrams = gramsExpr({
        weight: catalogItems.weight,
        unit: catalogItems.weightUnit,
      });
      const sourceGrams =
        normalize({
          weight: sourceItem.weight,
          unit: parseWeightUnit({ value: sourceItem.weightUnit }),
        }) || 0;

      // A source item with no usable weight cannot anchor a "lighter" filter,
      // so the flag degrades to plain similarity rather than returning an
      // empty list.
      const lighterFilter =
        lighterOnly && sourceGrams > 0
          ? and(isNotNull(catalogItems.weight), sql`${catalogGrams} < ${sourceGrams}`)
          : undefined;

      const similarCatalogItems = await db
        .tag('packs.getSimilarItems')
        .select({ ...catalogColumns, similarity: catalogSimilarity })
        .from(catalogItems)
        .where(
          and(
            sql`${catalogDistance} < ${maxCatalogDistance}`,
            isNotNull(catalogItems.embedding),
            lighterFilter,
          ),
        )
        .orderBy(catalogDistance)
        .limit(validLimit);

      const { embedding: _sourceEmbedding, ...sourceItemData } = sourceItem;

      return {
        items: similarCatalogItems,
        total: similarCatalogItems.length,
        sourceItem: sourceItemData,
      };
    },
    {
      params: z.object({ packId: z.string(), itemId: z.string() }),
      query: z.object({
        limit: z.string().optional(),
        threshold: z.string().optional(),
        lighter_only: z.string().optional(),
      }),
      isAuthenticated: true,
      detail: {
        tags: ['Pack Items'],
        summary: 'Get similar items to a pack item',
        security: [{ bearerAuth: [] }],
      },
    },
  );

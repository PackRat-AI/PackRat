import { createDb } from '@packrat/api/db';
import { DEFAULT_MODELS } from '@packrat/api/utils/ai/models';
import { createAIProvider } from '@packrat/api/utils/ai/provider';
import { getEnv } from '@packrat/api/utils/env-validation';
import { setQueryTag } from '@packrat/api/utils/queryMetrics';
import { PACK_CATEGORIES } from '@packrat/constants';
import { type NewPack, type NewPackItem, packItems, packs } from '@packrat/db/schema';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { computePackWeights } from '../utils/compute-pack';
import { CatalogService } from './catalogService';

const PACK_CONCEPTS_SYSTEM_PROMPT = `You are an expert Adventure Planner specializing in real-world outdoor and travel experiences. When given a specific count, generate that exact number of unique, practical adventure concepts that people can actually undertake. Each concept should include a name, a description, category, tags and a list of the logical items needed. Items should be rich descriptions optimized for a vector search against an items catalog to find the most suitable real-world item.`;

// OpenAI structured output runs in strict mode, which requires every property
// to be listed as required: no `.optional()` or `.default()` here, only
// `.nullable()` for values the model may leave out.
const packItemConceptSchema = z.object({
  item: z.string(),
  quantity: z.number().int().min(1),
  category: z.string(),
  consumable: z.boolean().describe('Whether the item is consumable'),
  worn: z.boolean().describe('Whether the item is worn'),
  notes: z.string().nullable(),
});

const packConceptSchema = z.object({
  name: z.string(),
  description: z.string(),
  category: z.enum(PACK_CATEGORIES),
  tags: z.array(z.string()),
  items: z.array(packItemConceptSchema),
});

type PackConcept = z.infer<typeof packConceptSchema>;
type PackItemConceptSchema = z.infer<typeof packItemConceptSchema>;

export class PackService {
  private db;
  private userId: string;

  constructor(userId: string) {
    this.userId = userId;
    this.db = createDb();
  }

  // Return type is inferred to preserve the narrow `catalogItem` projection
  // declared in the `with:` block below. Explicitly typing as
  // `Promise<PackWithItems | null>` would erase the joined-relation shape and
  // force consumers to assert it back (and tools like tsgo correctly reject
  // that as accessing a non-existent field).
  async getPackDetails(packId: string) {
    const pack = await this.db.tag('pack.getPackDetails').query.packs.findFirst({
      where: and(eq(packs.id, packId), eq(packs.userId, this.userId), eq(packs.deleted, false)),
      with: {
        items: {
          where: eq(packItems.deleted, false),
          with: {
            // Drop embedding + fat JSONB on the joined catalog row. computePackWeights
            // and downstream pack-detail callers only need scalars for rendering.
            // /catalog/:id remains the source of truth when the heavy JSONB is needed.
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
        },
      },
    });

    if (!pack) return null;
    return computePackWeights({ pack });
  }

  // The admin console passes isPublic: false so packs land as drafts for review.
  async generatePacks({ count, isPublic = true }: { count: number; isPublic?: boolean }) {
    if (count < 1) throw new Error('Count must be a positive integer');

    const concepts = await this.generatePackConcepts(count);

    const packsResult = await Promise.allSettled(
      concepts.map(async (concept) => {
        const packItems = await this.getItems(concept.items);
        return { ...concept, items: packItems };
      }),
    );

    const createdPacks = await this.db.transaction(async (tx) => {
      const packsToInsert: NewPack[] = [];
      const itemsToInsert: NewPackItem[] = [];
      for (const packResult of packsResult) {
        if (packResult.status === 'rejected') continue;
        const pack = packResult.value;
        const packId = crypto.randomUUID();
        packsToInsert.push({
          id: packId,
          userId: this.userId,
          name: pack.name,
          description: pack.description,
          category: pack.category,
          tags: pack.tags,
          isPublic,
          isAIGenerated: true,
          localCreatedAt: new Date(),
          localUpdatedAt: new Date(),
        });

        itemsToInsert.push(
          ...pack.items.map((item) => ({
            ...item,
            id: crypto.randomUUID(),
            packId,
            isAIGenerated: true,
            userId: this.userId,
          })),
        );
      }

      setQueryTag('pack.generatePacksInsertPacks');
      const createdPacks = await tx.insert(packs).values(packsToInsert).returning();
      setQueryTag('pack.generatePacksInsertItems');
      await tx.insert(packItems).values(itemsToInsert);
      return createdPacks;
    });

    return createdPacks;
  }

  private async generatePackConcepts(count: number): Promise<PackConcept[]> {
    const {
      OPENAI_API_KEY,
      AI_PROVIDER,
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

    const { generateObject } = await import('ai');
    const { object } = await generateObject({
      model: aiProvider(DEFAULT_MODELS.OPENAI_CHAT),
      output: 'array',
      schema: packConceptSchema,
      instructions: PACK_CONCEPTS_SYSTEM_PROMPT,
      prompt: `${count}`,
      temperature: 0.8,
    });

    return object;
  }

  private async getItems(
    packItemConcepts: PackItemConceptSchema[],
  ): Promise<Omit<NewPackItem, 'id' | 'userId' | 'packId'>[]> {
    const catalogService = new CatalogService();
    const searchResults = await catalogService.batchVectorSearch({
      queries: packItemConcepts.map((item) => item.item),
      limit: 1,
    });

    return packItemConcepts
      .map((item, idx) => {
        const catalogItem = searchResults.items[idx]?.[0];
        if (!catalogItem) return null;

        return {
          ...item,
          catalogItemId: catalogItem.id,
          name: catalogItem.name,
          description: catalogItem.description,
          weight: catalogItem.weight ?? 0,
          weightUnit: catalogItem.weightUnit ?? 'g',
          image: catalogItem.images?.[0],
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }
}

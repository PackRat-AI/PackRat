import { createDb, createDbClient } from '@packrat/api/db';
import { generateEmbedding, generateManyEmbeddings } from '@packrat/api/services/embeddingService';
import type { Env } from '@packrat/api/utils/env-validation';
import { getEnv } from '@packrat/api/utils/env-validation';
import {
  type CatalogItem,
  catalogItemEtlJobs,
  catalogItemOffers,
  catalogItems,
  type NewCatalogItem,
  type NewCatalogItemOffer,
} from '@packrat/db/schema';
import {
  and,
  asc,
  cosineDistance,
  count,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { getEmbeddingText } from '../utils/embeddingHelper';

function normalizeCatalogItem<T extends Record<string, unknown>>(
  item: T,
): T & {
  weight: number;
  weightUnit: NonNullable<CatalogItem['weightUnit']>;
} {
  const catalogItem = item as T & {
    weight?: number | null;
    weightUnit?: CatalogItem['weightUnit'] | null;
  };

  return {
    ...item,
    weight: catalogItem.weight ?? 0,
    weightUnit: catalogItem.weightUnit ?? 'g',
  };
}

export class CatalogService {
  private db;
  private env: Env;

  /**
   * - `new CatalogService()` – reads the isolate-level env (Elysia routes).
   * - `new CatalogService({ explicitEnv, useHttpDriver: true })` – queue handler path: caller
   *   passes the raw validated env, and we use the HTTP-only Neon driver (which is
   *   better suited for short-lived queue workers).
   */
  constructor({
    explicitEnv,
    useHttpDriver = false,
  }: { explicitEnv?: Env; useHttpDriver?: boolean } = {}) {
    if (explicitEnv && useHttpDriver) {
      this.env = explicitEnv;
      this.db = createDbClient(explicitEnv);
    } else if (explicitEnv) {
      this.env = explicitEnv;
      this.db = createDb();
    } else {
      this.env = getEnv();
      this.db = createDb();
    }
  }

  async getCatalogItems(params: {
    q?: string;
    limit?: number;
    offset?: number;
    category?: string;
    sort?: {
      field:
        | 'name'
        | 'brand'
        | 'category'
        | 'price'
        | 'ratingValue'
        | 'createdAt'
        | 'updatedAt'
        | 'usage';
      order: 'asc' | 'desc';
    };
  }): Promise<{
    // List-context items: every CatalogItem field EXCEPT the heavy ones the
    // service stops selecting per U4 (embedding + variants/techs/links/reviews/
    // qas/faqs). Detail endpoints (/catalog/:id) still return full rows.
    items: Omit<
      CatalogItem,
      'embedding' | 'productKey' | 'variants' | 'techs' | 'links' | 'reviews' | 'qas' | 'faqs'
    >[];
    total: number;
    limit: number;
    offset: number;
    nextOffset: number;
  }> {
    const { q, limit = 10, offset = 0, category, sort } = params;

    if (limit < 1) {
      throw new Error('Limit must be at least 1');
    }

    if (offset < 0) {
      throw new Error('Offset cannot be negative');
    }

    const conditions: SQL[] = [];
    // Relevance score for a `q` search. Null when not searching, in which case
    // ordering falls back to popularity as before.
    //
    // Two problems this addresses (see issue #2662, "Tent" returning leggings
    // and tote bags above actual tents):
    //
    //  1. Unanchored `ilike '%tent%'` matches the letters anywhere, including
    //     inside unrelated words — "consistent", "content", "intent", "patent"
    //     — which appear constantly in marketing copy. Free-text fields now
    //     require a word-boundary match (`\mtent\M`) instead of a substring,
    //     so incidental hits inside longer words no longer qualify at all.
    //     Short/structured fields (brand, model, sku) keep substring matching,
    //     where partial typing is the normal way to search.
    //
    //  2. Nothing ranked by the query — results were ordered purely by how
    //     often an item had been added to packs, so a popular pair of leggings
    //     that matched incidentally outranked an exact-name tent. Matches are
    //     now tiered by *where* they hit, with popularity kept only as a
    //     tiebreaker within a tier.
    let relevance: SQL | null = null;
    if (q) {
      const term = q.trim();
      // Escape regex metacharacters: `q` is user input and reaches a POSIX
      // regex operator below, where an unescaped `(` or `*` would either error
      // or silently change the match semantics.
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // `\m` / `\M` are POSIX word-boundary escapes (start/end of word).
      const wordBoundary = `\\m${escaped}\\M`;
      const nameWord = sql`${catalogItems.name} ~* ${wordBoundary}`;
      const descriptionWord = sql`COALESCE(${catalogItems.description}, '') ~* ${wordBoundary}`;
      const categoriesWord = sql`${catalogItems.categories}::text ~* ${wordBoundary}`;

      const searchCondition = or(
        nameWord,
        descriptionWord,
        categoriesWord,
        ilike(catalogItems.brand, `%${term}%`),
        ilike(catalogItems.model, `%${term}%`),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }

      // Higher is better. Exact name beats name-prefix beats name-word, all of
      // which beat a category match, which beats brand/model, which beats a
      // mention buried in the description.
      relevance = sql`(CASE
        WHEN lower(${catalogItems.name}) = lower(${term}) THEN 100
        WHEN ${catalogItems.name} ~* ${`^${escaped}\\M`} THEN 80
        WHEN ${nameWord} THEN 60
        WHEN ${categoriesWord} THEN 40
        WHEN ${catalogItems.brand} ILIKE ${`%${term}%`} OR ${catalogItems.model} ILIKE ${`%${term}%`} THEN 20
        ELSE 0
      END)`;
    }

    if (category) {
      conditions.push(sql`lower(${catalogItems.categories}::text) like lower(${`%${category}%`})`);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    // Build orderBy clause: relevance first when searching, else usage.
    // An explicit `sort` from the caller still wins over both.
    let orderBy = relevance
      ? [desc(relevance), desc(sql`COALESCE(pack_item_counts.count, 0)`), desc(catalogItems.id)]
      : [desc(sql`COALESCE(pack_item_counts.count, 0)`), desc(catalogItems.id)]; // default ordering by usage
    if (sort) {
      const { field, order } = sort;
      // All branches include `desc(catalogItems.id)` as a tiebreaker so that
      // LIMIT/OFFSET pagination is stable. Without it, rows sharing the same
      // sort-key value (e.g. all ETL-imported items have identical created_at)
      // are ordered non-deterministically by the planner, causing the same item
      // to appear on multiple pages and other items to be skipped entirely.
      if (field === 'category') {
        const firstCategory = sql`CASE WHEN jsonb_typeof(${catalogItems.categories}) = 'array' THEN ${catalogItems.categories}->>0 END`;
        orderBy = [
          order === 'desc' ? desc(firstCategory) : asc(firstCategory),
          desc(catalogItems.id),
        ];
      } else if (field === 'usage') {
        orderBy = [
          order === 'desc'
            ? desc(sql`COALESCE(pack_item_counts.count, 0)`)
            : asc(sql`COALESCE(pack_item_counts.count, 0)`),
          desc(catalogItems.id),
        ];
      } else {
        const sortColumn = catalogItems[field];
        if (sortColumn) {
          orderBy = [order === 'desc' ? desc(sortColumn) : asc(sortColumn), desc(catalogItems.id)];
        }
      }
    }

    if (!limit) {
      const items = await this.db
        .tag('catalog.getCatalogItems')
        .select({
          // List-context projection: scalar fields callers actually need for
          // browsing + filtering. Drops embedding (1536-dim, ~6KB JSON-encoded
          // per row) AND the fat JSONB (variants/techs/links/reviews/qas/faqs,
          // 10s of KB each). Keep these for /catalog/:id detail.
          // The win lands at the DB→Worker boundary, not just response Zod —
          // see plan Summary "Cost-mechanism note".
          id: catalogItems.id,
          name: catalogItems.name,
          productUrl: catalogItems.productUrl,
          sku: catalogItems.sku,
          weight: catalogItems.weight,
          weightUnit: catalogItems.weightUnit,
          description: catalogItems.description,
          categories: catalogItems.categories,
          images: catalogItems.images,
          brand: catalogItems.brand,
          model: catalogItems.model,
          ratingValue: catalogItems.ratingValue,
          color: catalogItems.color,
          size: catalogItems.size,
          price: catalogItems.price,
          availability: catalogItems.availability,
          seller: catalogItems.seller,
          productSku: catalogItems.productSku,
          material: catalogItems.material,
          currency: catalogItems.currency,
          condition: catalogItems.condition,
          reviewCount: catalogItems.reviewCount,
          createdAt: catalogItems.createdAt,
          updatedAt: catalogItems.updatedAt,
          pack_item_count: sql<number>`COALESCE(pack_item_counts.count, 0)`,
        })
        .from(catalogItems)
        .leftJoin(
          sql`(
            SELECT catalog_item_id, COUNT(*) as count
            FROM pack_items 
            WHERE deleted = false
            GROUP BY catalog_item_id
          ) as pack_item_counts`,
          sql`pack_item_counts.catalog_item_id = ${catalogItems.id}`,
        )
        .where(where)
        .orderBy(...orderBy);

      return {
        items: items.map(({ pack_item_count, ...item }) => normalizeCatalogItem(item)),
        limit: items.length,
        total: items.length,
        offset: 0,
        nextOffset: items.length,
      };
    }

    const [itemsWithCounts, totalCountResult] = await Promise.all([
      this.db
        .tag('catalog.getCatalogItems')
        .select({
          // List-context projection: scalar fields callers actually need for
          // browsing + filtering. Drops embedding (1536-dim, ~6KB JSON-encoded
          // per row) AND the fat JSONB (variants/techs/links/reviews/qas/faqs,
          // 10s of KB each). Keep these for /catalog/:id detail.
          // The win lands at the DB→Worker boundary, not just response Zod —
          // see plan Summary "Cost-mechanism note".
          id: catalogItems.id,
          name: catalogItems.name,
          productUrl: catalogItems.productUrl,
          sku: catalogItems.sku,
          weight: catalogItems.weight,
          weightUnit: catalogItems.weightUnit,
          description: catalogItems.description,
          categories: catalogItems.categories,
          images: catalogItems.images,
          brand: catalogItems.brand,
          model: catalogItems.model,
          ratingValue: catalogItems.ratingValue,
          color: catalogItems.color,
          size: catalogItems.size,
          price: catalogItems.price,
          availability: catalogItems.availability,
          seller: catalogItems.seller,
          productSku: catalogItems.productSku,
          material: catalogItems.material,
          currency: catalogItems.currency,
          condition: catalogItems.condition,
          reviewCount: catalogItems.reviewCount,
          createdAt: catalogItems.createdAt,
          updatedAt: catalogItems.updatedAt,
          pack_item_count: sql<number>`COALESCE(pack_item_counts.count, 0)`,
        })
        .from(catalogItems)
        .leftJoin(
          sql`(
            SELECT catalog_item_id, COUNT(*) as count
            FROM pack_items
            WHERE deleted = false
            GROUP BY catalog_item_id
          ) as pack_item_counts`,
          sql`pack_item_counts.catalog_item_id = ${catalogItems.id}`,
        )
        .where(where)
        .orderBy(...orderBy)
        .limit(limit)
        .offset(offset),
      this.db
        .tag('catalog.getCatalogItemsCount')
        .select({ totalCount: count() })
        .from(catalogItems)
        .where(where),
    ]);
    const totalCount = totalCountResult[0]?.totalCount ?? 0;

    const items = itemsWithCounts.map(({ pack_item_count, ...item }) => normalizeCatalogItem(item));

    return {
      items: items.map(normalizeCatalogItem),
      total: Number(totalCount),
      limit,
      offset,
      nextOffset: offset + limit,
    };
  }

  async vectorSearch({
    q,
    opts = {},
  }: {
    q: string;
    opts?: { limit?: number; offset?: number };
  }): Promise<{
    items: (Omit<CatalogItem, 'embedding'> & { similarity: number })[];
    total: number;
    limit: number;
    offset: number;
    nextOffset: number;
  }> {
    const { limit = 10, offset = 0 } = opts;
    if (!q || q.trim() === '') {
      return {
        items: [],
        total: 0,
        limit,
        offset,
        nextOffset: offset + limit,
      };
    }

    const embedding = await generateEmbedding({
      value: q,
      openAiApiKey: this.env.OPENAI_API_KEY,
      provider: this.env.AI_PROVIDER,
      cloudflareAccountId: this.env.CLOUDFLARE_ACCOUNT_ID,
      cloudflareGatewayId: this.env.CLOUDFLARE_AI_GATEWAY_ID,
      cloudflareApiToken: this.env.CLOUDFLARE_API_TOKEN,
      cloudflareAiBinding: this.env.AI,
    });

    if (!embedding) {
      return {
        items: [],
        total: 0,
        limit,
        offset,
        nextOffset: offset + limit,
      };
    }

    // ORDER BY the raw cosine distance so the HNSW index (vector_cosine_ops
    // on embedding_idx) can serve the query. Wrapping the distance in
    // `1 - (...)` and ordering by that DESC made the planner fall back to
    // Seq Scan + Sort across all ~1.79M catalog rows — ~115× more expensive
    // than HNSW per EXPLAIN against prod. The `similarity` field is still
    // computed and returned for caller compatibility (response shape
    // unchanged); only the SQL operators ORDER BY / WHERE see the raw
    // distance, which is what HNSW is built to serve.
    const distance = cosineDistance(catalogItems.embedding, embedding);
    const similarity = sql<number>`1 - (${distance})`;

    const { embedding: _embedding, ...columnsToSelect } = getTableColumns(catalogItems);

    // `distance < 0.9` is equivalent to the previous `similarity > 0.1`.
    const vectorWhere = and(isNotNull(catalogItems.embedding), sql`${distance} < 0.9`);

    // We deliberately do NOT run an exact `count(*)` over the match set here.
    // That count has no LIMIT/ORDER BY, so HNSW can't serve it — the planner
    // falls back to a Seq Scan computing cosine distance for ALL ~1.79M
    // catalog rows, which takes ~125s and 524s the request at the CF edge.
    // For a top-N semantic search the exact match total is also near-useless
    // (distance < 0.9 matches most of the catalog). We fetch one extra row
    // (`limit + 1`) so we can report a truthful `nextOffset`/`hasMore` from
    // the page itself, at HNSW speed.
    const rows = await this.db
      .tag('catalog.vectorSearch')
      .select({
        ...columnsToSelect,
        similarity,
      })
      .from(catalogItems)
      .where(vectorWhere)
      .orderBy(distance) // ASC; HNSW-eligible
      .limit(limit + 1)
      .offset(offset);

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;

    return {
      items,
      // `total` is a lower bound (rows seen through this page), not an exact
      // catalog-wide match count — see the comment above on why the exact
      // count is intentionally not computed.
      total: offset + items.length,
      limit,
      offset,
      nextOffset: hasMore ? offset + limit : offset + items.length,
    };
  }

  async batchVectorSearch({ queries, limit = 5 }: { queries: string[]; limit?: number }): Promise<{
    items: (Omit<CatalogItem, 'embedding'> & { similarity: number })[][];
  }> {
    if (!queries || queries.length === 0) {
      return {
        items: [],
      };
    }

    const embeddings = await generateManyEmbeddings({
      values: queries,
      openAiApiKey: this.env.OPENAI_API_KEY,
      cloudflareAccountId: this.env.CLOUDFLARE_ACCOUNT_ID,
      cloudflareGatewayId: this.env.CLOUDFLARE_AI_GATEWAY_ID,
      cloudflareApiToken: this.env.CLOUDFLARE_API_TOKEN,
      provider: this.env.AI_PROVIDER,
      cloudflareAiBinding: this.env.AI,
    });

    if (!embeddings) {
      return {
        items: [],
      };
    }

    const searchTasks = embeddings.map((embedding) => {
      if (!embedding) {
        return Promise.resolve([]);
      }

      // HNSW-eligible: ORDER BY the raw distance ASC. See vectorSearch above
      // for the full rationale on why `1 - (...)` wrapping defeats HNSW.
      const distance = cosineDistance(catalogItems.embedding, embedding);
      const similarity = sql<number>`1 - (${distance})`;
      const { embedding: _embedding, ...columnsToSelect } = getTableColumns(catalogItems);
      return this.db
        .tag('catalog.batchVectorSearch')
        .select({
          ...columnsToSelect,
          similarity,
        })
        .from(catalogItems)
        .where(and(isNotNull(catalogItems.embedding), sql`${distance} < 0.9`))
        .orderBy(distance)
        .limit(limit);
    });

    const items = await Promise.all(searchTasks);

    return {
      items,
    };
  }

  async getCategories(limit = 10) {
    const rows = await this.db
      .tag('catalog.getCategories')
      .select({
        category: sql<string>`jsonb_array_elements_text(${catalogItems.categories})`,
      })
      .from(catalogItems)
      .where(sql`jsonb_typeof(${catalogItems.categories}) = 'array'`)
      .groupBy(sql`jsonb_array_elements_text(${catalogItems.categories})`)
      .orderBy(desc(sql`count(*)`))
      .limit(limit);

    return rows.map((row) => String(row.category));
  }

  /**
   * Batch upsert catalog items:
   * - For each item, insert or update only non-empty fields
   */

  async upsertCatalogItems(
    items: NewCatalogItem[],
  ): Promise<
    Pick<
      CatalogItem,
      'id' | 'sku' | 'productKey' | 'name' | 'description' | 'categories' | 'brand'
    >[]
  > {
    const columns = getTableColumns(catalogItems);

    // Project only the fields downstream needs: id + sku for tracking, plus the
    // embedding-watched fields (name, description, categories, brand) the regen
    // diff below reads. Stops Postgres from shipping full rows incl. 1536-dim
    // embedding + reviews/qas/faqs back per 100-row batch.
    //
    // Type note: Drizzle 0.45.x narrows the insert query type after
    // `.onConflictDoUpdate()` such that the field-projected `.returning()`
    // overload is no longer visible — only the no-arg version. The runtime
    // honors the fields object regardless, so we cast the call site to the
    // base shape and annotate the return type explicitly. Cost win lands in
    // SQL (`RETURNING id, sku, name, description, categories, brand`).
    const returningFields = {
      id: catalogItems.id,
      sku: catalogItems.sku,
      productKey: catalogItems.productKey,
      name: catalogItems.name,
      description: catalogItems.description,
      categories: catalogItems.categories,
      brand: catalogItems.brand,
    };

    const upsertQuery = this.db
      .tag('catalog.upsertItem')
      .insert(catalogItems)
      .values(items)
      .onConflictDoUpdate({
        target: catalogItems.productKey,
        set: Object.values(columns).reduce<Record<string, SQL>>((acc, col) => {
          if (col.name === 'sku' || col.name === 'product_url') {
            // The product keeps the listing it was created from; other
            // listings of the same product are stored as offers.
            acc[col.name] = sql`${col}`;
          } else if (col.name === 'id' || col.name === 'created_at') {
            // Never overwrite PK or original creation timestamp
            acc[col.name] = sql`COALESCE(${col}, excluded.${sql.identifier(col.name)})`;
          } else if (col.name === 'weight') {
            // Keep old weight if new weight is missing or invalid (0 / negative)
            acc[col.name] =
              sql`CASE WHEN excluded.${sql.identifier('weight')} IS NOT NULL AND excluded.${sql.identifier('weight')} > 0 THEN excluded.${sql.identifier('weight')} ELSE COALESCE(${catalogItems.weight}, excluded.${sql.identifier('weight')}) END`;
          } else if (col.name === 'weight_unit') {
            // weight_unit stays in sync with weight validity
            acc[col.name] =
              sql`CASE WHEN excluded.${sql.identifier('weight')} IS NOT NULL AND excluded.${sql.identifier('weight')} > 0 THEN excluded.${sql.identifier('weight_unit')} ELSE COALESCE(${catalogItems.weightUnit}, excluded.${sql.identifier('weight_unit')}) END`;
          } else if (col.name === 'embedding') {
            // Preserve existing embedding when input doesn't provide one.
            // processValidItemsBatch passes embedding: undefined (→ NULL in
            // INSERT) for the "reuse existing" partition; COALESCE keeps the
            // stored vector, avoiding a redundant write that would count as
            // n_tup_upd + dirty the HNSW page even when bytes are identical.
            // Fresh items always carry a non-null embedding so this branch
            // doesn't affect them.
            acc[col.name] =
              sql`COALESCE(excluded.${sql.identifier(col.name)}, ${catalogItems.embedding})`;
          } else {
            acc[col.name] = sql`excluded.${sql.identifier(col.name)}`;
          }
          return acc;
        }, {}),
      });

    // Cast the call site to bypass the 0.45.x overload-narrowing; the explicit
    // return-type annotation on the function keeps consumer-facing safety.
    const upsertedItems = await (
      upsertQuery as unknown as {
        returning: (
          fields: typeof returningFields,
        ) => Promise<
          Pick<
            CatalogItem,
            'id' | 'sku' | 'productKey' | 'name' | 'description' | 'categories' | 'brand'
          >[]
        >;
      }
    ).returning(returningFields);

    // F4: an embedding-regen diff loop previously lived here. It was dead
    // code — the UPSERT `set` clause uses `excluded.<col>` for the
    // embedding-watched columns, so the returned row's values were always
    // equal to the input's values, making `inputItem[field] !== item[field]`
    // structurally always-false. The actual source-text diff now lives
    // upstream in `processValidItemsBatch` (where it can run BEFORE
    // generateManyEmbeddings, avoiding redundant OpenAI calls entirely).
    // See docs/brainstorms/2026-06-01-embedding-regen-anomaly-requirements.md.

    return upsertedItems;
  }

  /**
   * Product key each already-stored listing belongs to, so a renamed listing
   * updates its product instead of colliding with it as a new one.
   */
  async fetchProductKeysBySku(skus: string[]): Promise<Map<string, string>> {
    if (skus.length === 0) return new Map();
    const rows = await this.db
      .tag('catalog.productKeysBySku')
      .select({ sku: catalogItemOffers.sku, productKey: catalogItems.productKey })
      .from(catalogItemOffers)
      .innerJoin(catalogItems, eq(catalogItems.id, catalogItemOffers.catalogItemId))
      .where(inArray(catalogItemOffers.sku, skus));
    return new Map(
      rows.flatMap((row) => (row.productKey === null ? [] : [[row.sku, row.productKey] as const])),
    );
  }

  /**
   * Upsert retailer listings by SKU. Offers carry no embedding, so these
   * writes never touch the catalog HNSW index.
   */
  async upsertCatalogOffers(offers: NewCatalogItemOffer[]): Promise<void> {
    if (offers.length === 0) return;
    await this.db
      .tag('catalog.upsertOffers')
      .insert(catalogItemOffers)
      .values(offers)
      .onConflictDoUpdate({
        target: catalogItemOffers.sku,
        set: {
          catalogItemId: sql`excluded.catalog_item_id`,
          productUrl: sql`excluded.product_url`,
          price: sql`excluded.price`,
          currency: sql`excluded.currency`,
          seller: sql`excluded.seller`,
          availability: sql`excluded.availability`,
          color: sql`excluded.color`,
          size: sql`excluded.size`,
          condition: sql`excluded.condition`,
          productSku: sql`excluded.product_sku`,
          updatedAt: sql`now()`,
        },
      });
  }

  async trackEtlJob({
    itemIds,
    jobId,
  }: {
    itemIds: Pick<CatalogItem, 'id'>[];
    jobId: string;
  }): Promise<void> {
    await this.db
      .tag('catalog.createEtlJob')
      .insert(catalogItemEtlJobs)
      .values(
        itemIds.map((item) => ({
          catalogItemId: item.id,
          etlJobId: jobId,
        })),
      );
  }

  /**
   * Bulk-fetch existing catalog rows by SKU, projecting only the columns the
   * ETL embedding-regen diff needs: the existing embedding (so unchanged
   * source-text items can reuse it instead of re-calling OpenAI) plus every
   * field `getEmbeddingText` reads.
   *
   * Used by `processValidItemsBatch` to skip redundant OpenAI embedding calls
   * when the upserted row's source text hasn't changed — fixes the F4
   * embedding-regen anomaly captured in
   * `docs/brainstorms/2026-06-01-embedding-regen-anomaly-requirements.md`.
   *
   * Projection is explicit (not getTableColumns) per the U9 lint discipline.
   */
  async fetchExistingForRegen(
    productKeys: string[],
  ): Promise<
    Map<
      string,
      Pick<
        CatalogItem,
        | 'id'
        | 'productKey'
        | 'embedding'
        | 'name'
        | 'description'
        | 'brand'
        | 'model'
        | 'categories'
        | 'variants'
        | 'techs'
        | 'color'
        | 'size'
        | 'material'
        | 'reviews'
        | 'qas'
        | 'faqs'
      >
    >
  > {
    if (productKeys.length === 0) return new Map();
    const rows = await this.db
      .tag('catalog.fetchForEmbeddingRegen')
      .select({
        id: catalogItems.id,
        productKey: catalogItems.productKey,
        embedding: catalogItems.embedding,
        name: catalogItems.name,
        description: catalogItems.description,
        brand: catalogItems.brand,
        model: catalogItems.model,
        categories: catalogItems.categories,
        variants: catalogItems.variants,
        techs: catalogItems.techs,
        color: catalogItems.color,
        size: catalogItems.size,
        material: catalogItems.material,
        reviews: catalogItems.reviews,
        qas: catalogItems.qas,
        faqs: catalogItems.faqs,
      })
      .from(catalogItems)
      .where(inArray(catalogItems.productKey, productKeys));
    return new Map(rows.map((r) => [r.productKey ?? '', r]));
  }

  async queueEmbeddingJobs(): Promise<{ count: number }> {
    const BATCH_SIZE = 100;

    // Get count of items without embeddings
    const queueTotalCountResult = await this.db
      .tag('catalog.countForEmbeddingQueue')
      .select({ totalCount: count() })
      .from(catalogItems)
      .where(isNull(catalogItems.embedding));

    const total = Number(queueTotalCountResult[0]?.totalCount ?? 0);
    console.log(`Queuing ${total} items for embeddings`);

    if (total === 0) {
      return { count: 0 };
    }

    // Get items without embeddings
    const itemsWithoutEmbeddings = await this.db
      .tag('catalog.getIdsForEmbeddingQueue')
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(isNull(catalogItems.embedding));

    const totalBatches = Math.ceil(itemsWithoutEmbeddings.length / BATCH_SIZE);

    for (let i = 0; i < totalBatches; i++) {
      const currentBatch = itemsWithoutEmbeddings.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);

      try {
        // Send batch of items to the embeddings queue
        await this.env.EMBEDDINGS_QUEUE.sendBatch(currentBatch.map((item) => ({ body: item })));
        console.log(`Queued batch ${i + 1}/${totalBatches}`);
      } catch (error) {
        console.error(`Failed to queue batch ${i + 1}/${totalBatches}:`, error);
        throw new Error(
          `Failed to queue batch ${i + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          { cause: error },
        );
      }
    }

    console.log(`Completed queuing ${total} items in ${totalBatches} batches`);
    return { count: total };
  }

  async handleEmbeddingsBatch(batch: MessageBatch): Promise<void> {
    const batchSize = batch.messages.length;
    console.log(`Processing batch: ${batchSize} items`);

    // Project only the fields getEmbeddingText reads. Drops embedding (null
    // here anyway — these are items being backfilled), plus every scalar the
    // helper doesn't touch (price, ratingValue, availability, seller,
    // productSku, currency, condition, reviewCount, images, links, weight,
    // weightUnit, productUrl, sku, timestamps). The fat JSONB cols (reviews,
    // qas, faqs, variants, techs) ARE pulled because getEmbeddingText uses
    // them — that's unavoidable for embedding regen.
    const itemsToEmbed = await this.db
      .tag('catalog.getItemsForEmbeddingBatch')
      .select({
        id: catalogItems.id,
        name: catalogItems.name,
        description: catalogItems.description,
        brand: catalogItems.brand,
        model: catalogItems.model,
        categories: catalogItems.categories,
        variants: catalogItems.variants,
        techs: catalogItems.techs,
        color: catalogItems.color,
        size: catalogItems.size,
        material: catalogItems.material,
        reviews: catalogItems.reviews,
        qas: catalogItems.qas,
        faqs: catalogItems.faqs,
      })
      .from(catalogItems)
      .where(
        inArray(
          catalogItems.id,
          batch.messages.map((message) => (message.body as { id: number }).id),
        ),
      );

    // Prepare texts for batch embedding
    const embeddingTexts = itemsToEmbed.map((item) => getEmbeddingText({ item }));

    try {
      // Generate embeddings in batch
      const embeddings = await generateManyEmbeddings({
        openAiApiKey: this.env.OPENAI_API_KEY,
        values: embeddingTexts,
        cloudflareAccountId: this.env.CLOUDFLARE_ACCOUNT_ID,
        cloudflareGatewayId: this.env.CLOUDFLARE_AI_GATEWAY_ID,
        cloudflareApiToken: this.env.CLOUDFLARE_API_TOKEN,
        provider: this.env.AI_PROVIDER,
        cloudflareAiBinding: this.env.AI,
      });

      // Update items with embeddings
      for (let i = 0; i < itemsToEmbed.length; i++) {
        const item = itemsToEmbed[i];
        const embedding = embeddings[i];
        if (!item || embedding === undefined) continue;
        await this.db
          .tag('catalog.updateEmbedding')
          .update(catalogItems)
          .set({ embedding, updatedAt: new Date() })
          .where(eq(catalogItems.id, item.id));
      }

      console.log(`Completed batch: ${itemsToEmbed.length} embeddings generated`);
    } catch (error) {
      console.error('Embeddings batch failed:', error);
      throw new Error(
        `Failed to generate embeddings: ${error instanceof Error ? error.message : 'Unknown error'}`,
        { cause: error },
      );
    }
  }
}

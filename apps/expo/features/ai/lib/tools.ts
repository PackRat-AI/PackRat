/**
 * Tools for the local on-device AI model (Apple Foundation Models / Llama).
 *
 * These tools operate on:
 *  - Local Legend-State stores (packs, packItems) for data already on device
 *  - The API via the typed `apiClient` for data that requires a network call
 *
 * All tools mirror the server-side tools in packages/api/src/utils/ai/tools.ts.
 * Network-dependent tools (vectorSearch, RAG, webSearch, executeSql) proxy
 * through authenticated API endpoints.
 */

import { isString } from '@packrat/guards';
import { first } from '@packrat/utils';
import * as Sentry from '@sentry/react-native';
import { tool } from 'ai';
import { getPackItems, packItemsStore } from 'expo-app/features/packs/store/packItems';
import { packsStore } from 'expo-app/features/packs/store/packs';
import {
  describeAddedItem,
  listUserPacksFromStore,
  packNotFound,
  prepareAddItemToPack,
  resolvePackRef,
} from 'expo-app/features/packs/utils/chatPackTools';
import { writePackItem } from 'expo-app/features/packs/utils/writePackItem';
import {
  formatWeatherData,
  getWeatherData,
  searchLocations,
} from 'expo-app/features/weather/lib/weatherService';
import { apiClient } from 'expo-app/lib/api/packrat';
import { z } from 'zod';

function trimCatalogItem(item: unknown) {
  // safe-cast: items originate from the PackRat API which returns typed JSON objects
  const obj = item as Record<string, unknown>;
  const cats = Array.isArray(obj.categories) ? (obj.categories as string[]).slice(0, 2) : [];
  return {
    id: obj.id,
    name: obj.name,
    brand: obj.brand,
    weight: obj.weight,
    weightUnit: obj.weightUnit,
    categories: cats,
    price: obj.price,
    ratingValue: obj.ratingValue,
    description: isString(obj.description) ? obj.description.slice(0, 120) : undefined,
  };
}

export function createLocalTools(isAuthenticated = false) {
  const allTools = {
    listUserPacks: tool({
      description:
        "List the signed-in user's own packs. Use this to resolve a pack the user mentions by " +
        'NAME (for example "my Japan Trip pack") into a pack id before calling getPackDetails ' +
        'or addItemToPack. Returns id, name, category and description for each match.',
      inputSchema: z.object({
        nameQuery: z
          .string()
          .optional()
          .describe(
            'Optional fuzzy/partial name filter, matched case-insensitively against the pack ' +
              "name. Omit to list all of the user's packs.",
          ),
      }),
      execute: async ({ nameQuery }) => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'listUserPacks called',
          level: 'info',
          data: { nameQuery },
        });
        try {
          return listUserPacksFromStore({ packs: packsStore.get(), nameQuery });
        } catch (error) {
          Sentry.captureException(error, {
            tags: { feature: 'ai.tool', action: 'listUserPacks' },
            extra: { nameQuery },
          });
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to list packs',
          };
        }
      },
    }),

    getPackDetails: tool({
      description:
        'Get detailed information about a specific pack including all its items, weights, and categories. Use this when the user asks about a specific pack by name or ID.',
      inputSchema: z.object({
        packId: z
          .string()
          .optional()
          .describe('The ID of the pack to get details for. If omitted, lists all packs.'),
      }),
      execute: async ({ packId }) => {
        try {
          const allPacks = packsStore.get();

          if (packId) {
            const pack = resolvePackRef({ packs: allPacks, ref: packId });
            if (!pack) return packNotFound({ packs: allPacks, ref: packId });
            const items = getPackItems(pack.id);
            const categories = Array.from(
              new Set(items.map((item) => item.category || 'Uncategorized')),
            );
            return {
              success: true,
              data: { ...pack, items, categories },
            };
          }

          const packs = Object.values(allPacks).filter((p) => !p.deleted);
          return {
            success: true,
            data: packs.map((p) => ({
              id: p.id,
              name: p.name,
              description: p.description,
              category: p.category,
              isPublic: p.isPublic,
              tags: p.tags,
            })),
          };
        } catch (error) {
          Sentry.captureException(error, {
            tags: { feature: 'ai.tool', action: 'getPackDetails' },
            extra: { packId },
          });
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to get pack details',
          };
        }
      },
    }),

    addItemToPack: tool({
      description:
        "Add a gear item to one of the signed-in user's packs. Resolve the pack by name with " +
        'listUserPacks first and pass its id — never guess a pack id. Prefer filling in weight ' +
        "and category from a catalog lookup so the pack's weight totals stay meaningful.",
      inputSchema: z.object({
        packId: z.string().describe('The ID of the pack to add the item to'),
        name: z.string().describe('Name of the item, for example "Merino T-Shirt"'),
        weight: z
          .number()
          .optional()
          .describe('Weight of a single unit, in the unit given by weightUnit'),
        weightUnit: z
          .enum(['g', 'kg', 'oz', 'lb'])
          .optional()
          .describe('Unit for weight. Required when weight is given.'),
        quantity: z.number().int().min(1).optional().describe('How many to add. Defaults to 1.'),
        category: z
          .string()
          .optional()
          .describe('Category such as clothing, shelter, cooking, electronics'),
        consumable: z.boolean().optional().describe('True for items used up on the trip'),
        worn: z.boolean().optional().describe('True for items worn rather than carried'),
        notes: z.string().optional().describe('Optional free-text notes'),
        catalogItemId: z
          .string()
          .optional()
          .describe('Catalog item id, when chosen from the catalog'),
      }),
      execute: async (input) => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'addItemToPack called',
          level: 'info',
          data: { packId: input.packId, name: input.name },
        });
        try {
          const prepared = prepareAddItemToPack({ packs: packsStore.get(), input });
          if (!prepared.success) return prepared;

          const { pack, itemData } = prepared.data;
          const created = writePackItem({ packId: pack.id, itemData });

          return { success: true, data: describeAddedItem({ pack, item: created }) };
        } catch (error) {
          Sentry.captureException(error, {
            tags: { feature: 'ai.tool', action: 'addItemToPack' },
            extra: { packId: input.packId, itemName: input.name },
          });
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to add the item',
          };
        }
      },
    }),

    getPackItemDetails: tool({
      description:
        'Get detailed information about a specific item in a pack, including weight, category, quantity and notes.',
      inputSchema: z.object({
        itemId: z.string().describe('The ID of the pack item to get details for'),
      }),
      execute: async ({ itemId }) => {
        try {
          const item = packItemsStore.get()[itemId];
          if (!item || item.deleted) {
            return { success: false, error: 'Item not found' };
          }
          return { success: true, data: item };
        } catch (error) {
          Sentry.captureException(error, {
            tags: { feature: 'ai.tool', action: 'getPackItemDetails' },
            extra: { itemId },
          });
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to get item details',
          };
        }
      },
    }),

    getWeatherForLocation: tool({
      description:
        'Get current weather information for a specific location. Use this when the user asks about weather for a city, trail, or coordinates.',
      inputSchema: z.object({
        location: z
          .string()
          .describe('Location to get weather for (city name, state, trail name, etc.)'),
      }),
      execute: async ({ location }) => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'getWeatherForLocation called',
          level: 'info',
          data: { location },
        });
        try {
          const results = await searchLocations(location);
          if (!results.length) {
            return { success: false, error: `No location found for "${location}"` };
          }
          const firstResult = first(results);
          if (!firstResult) {
            return { success: false, error: `No location found for "${location}"` };
          }
          const weatherData = await getWeatherData(firstResult.id);
          // Weather screens' data is °C and km/h; the card needs to know, as the cloud tool's is not.
          return { success: true, data: { ...formatWeatherData(weatherData), units: 'metric' } };
        } catch (error) {
          Sentry.captureException(error, {
            tags: { feature: 'ai.tool', action: 'getWeatherForLocation' },
            extra: { location },
          });
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to get weather data',
          };
        }
      },
    }),

    getCatalogItems: tool({
      description:
        'Retrieve outdoor gear items from the PackRat catalog database with optional filters. Use this when the user asks about gear recommendations or wants to browse catalog items.',
      inputSchema: z.object({
        query: z.string().optional().describe('Optional search query to filter catalog items'),
        category: z.string().optional().describe('Optional category to filter catalog items'),
        limit: z
          .number()
          .min(1)
          .max(10)
          .optional()
          .describe('Number of results to return (default 5, max 10)'),
        offset: z.number().min(0).optional().describe('Offset for pagination'),
      }),
      execute: async ({ query, category, limit = 5, offset: _offset = 0 }) => {
        console.log('getCatalogItems called with', { query, category, limit, offset: _offset });
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'getCatalogItems called',
          level: 'info',
          data: { query, category, limit },
        });
        const { data, error } = await apiClient.catalog.get({
          query: {
            page: 1,
            limit,
            ...(query ? { q: query } : {}),
            ...(category ? { category } : {}),
          },
        });
        if (error) {
          Sentry.captureException(
            new Error(String(error.value ?? 'Failed to retrieve catalog items')),
            {
              tags: { feature: 'ai.tool', action: 'getCatalogItems' },
              extra: { query, category, limit, apiError: error.value, httpStatus: error.status },
            },
          );
          return { success: false, error: error.value ?? 'Failed to retrieve catalog items' };
        }
        const items = Array.isArray(data) ? data : ((data as { items?: unknown[] })?.items ?? []);
        const trimmedItems = items.map((item) => trimCatalogItem(item));
        console.log('getCatalogItems returning', { items: trimmedItems });
        return { success: true, data: { items: trimmedItems } };
      },
    }),

    catalogVectorSearch: tool({
      description:
        'Search the comprehensive gear database using vector/semantic similarity. Prefer this over getCatalogItems when the user describes gear in natural language rather than exact keywords.',
      inputSchema: z.object({
        query: z.string().min(1).describe('Natural language search query to find catalog items'),
        limit: z
          .number()
          .min(1)
          .max(10)
          .optional()
          .describe('Number of results to return (default 5, max 10)'),
        offset: z.number().min(0).optional().describe('Offset for pagination'),
      }),
      execute: async ({ query, limit = 5, offset = 0 }) => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'catalogVectorSearch called',
          level: 'info',
          data: { query, limit, offset },
        });
        const { data, error } = await apiClient.catalog['vector-search'].get({
          query: { q: query, limit, offset },
        });
        if (error) {
          Sentry.captureException(
            new Error(String(error.value ?? 'Failed to perform vector search')),
            {
              tags: { feature: 'ai.tool', action: 'catalogVectorSearch' },
              extra: { query, limit, offset, apiError: error.value, httpStatus: error.status },
            },
          );
          return { success: false, error: error.value ?? 'Failed to perform vector search' };
        }
        const items = Array.isArray(data) ? data : ((data as { items?: unknown[] })?.items ?? []);
        return {
          success: true,
          data: { items: items.map((item) => trimCatalogItem(item)) },
        };
      },
    }),

    searchPackratOutdoorGuidesRAG: tool({
      description:
        'Search the PackRat outdoor guides knowledge base using RAG (Retrieval-Augmented Generation). Use this when the user asks about hiking tips, gear advice, or outdoor techniques.',
      inputSchema: z.object({
        query: z.string().min(1).describe('Search query for outdoor guides'),
        limit: z
          .number()
          .min(1)
          .max(100)
          .optional()
          .describe('Number of results to return (default 5)'),
      }),
      execute: async ({ query, limit = 5 }) => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'searchPackratOutdoorGuidesRAG called',
          level: 'info',
          data: { query, limit },
        });
        const { data, error } = await apiClient.ai['rag-search'].get({
          query: { q: query, limit },
        });
        if (error) {
          Sentry.captureException(
            new Error(String(error.value ?? 'Failed to search outdoor guides')),
            {
              tags: { feature: 'ai.tool', action: 'searchPackratOutdoorGuidesRAG' },
              extra: { query, limit, apiError: error.value, httpStatus: error.status },
            },
          );
          return { success: false, error: error.value ?? 'Failed to search outdoor guides' };
        }
        return { success: true, data };
      },
    }),

    webSearchTool: tool({
      description: `Search the web for current information, news, deals, recommendations, and real-time data.
        Use this when users ask about:
        - Current events or recent news
        - Product deals, prices, or reviews
        - Travel recommendations (trails, hikes, destinations)
        - Weather conditions
        - Recent developments in any field
        - Anything requiring up-to-date information`,
      inputSchema: z.object({
        query: z.string().describe('The search query - be specific and include relevant keywords'),
      }),
      execute: async ({ query }) => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'webSearchTool called',
          level: 'info',
          data: { query },
        });
        const { data, error } = await apiClient.ai['web-search'].get({
          query: { q: query },
        });
        if (error) {
          Sentry.captureException(new Error(String(error.value ?? 'Web search failed')), {
            tags: { feature: 'ai.tool', action: 'webSearchTool' },
            extra: { query, apiError: error.value, httpStatus: error.status },
          });
          return { success: false, error: error.value ?? 'Search failed' };
        }
        return { success: true, data };
      },
    }),

    executeSql: tool({
      description:
        'Execute read-only SQL queries against the database. Only SELECT statements are allowed. Call getDatabaseSchema first if you need to know the available tables and columns.',
      inputSchema: z.object({
        query: z
          .string()
          .describe('SQL SELECT statement to execute. Must be a valid SELECT query.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe('Maximum number of rows to return (default: 100, max: 1000)'),
      }),
      execute: async ({ query, limit = 100 }) => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'executeSql called',
          level: 'info',
          data: { limit },
        });
        const { data, error } = await apiClient.ai['execute-sql'].post({ query, limit });
        if (error) {
          Sentry.captureException(new Error(String(error.value ?? 'Failed to execute SQL query')), {
            tags: { feature: 'ai.tool', action: 'executeSql' },
            extra: { apiError: error.value, httpStatus: error.status },
          });
          return { success: false, error: error.value ?? 'Failed to execute query' };
        }
        return data;
      },
    }),

    getDatabaseSchema: tool({
      description:
        'Retrieve the database schema (table names and columns). Call this before executeSql if you are unsure which tables or columns exist.',
      inputSchema: z.object({}),
      execute: async () => {
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'getDatabaseSchema called',
          level: 'info',
        });
        const { data, error } = await apiClient.ai['db-schema'].get();
        if (error) {
          Sentry.captureException(
            new Error(String(error.value ?? 'Failed to retrieve database schema')),
            {
              tags: { feature: 'ai.tool', action: 'getDatabaseSchema' },
              extra: { apiError: error.value, httpStatus: error.status },
            },
          );
          return { success: false, error: error.value ?? 'Failed to retrieve database schema' };
        }
        return { success: true, data };
      },
    }),
  };

  if (isAuthenticated) {
    return allTools;
  }

  // For unauthenticated users, only expose tools that operate on local device data.
  const { listUserPacks, getPackDetails, getPackItemDetails, addItemToPack } = allTools;
  return { listUserPacks, getPackDetails, getPackItemDetails, addItemToPack };
}

export type LocalTools = ReturnType<typeof createLocalTools>;

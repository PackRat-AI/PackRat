import { DEFAULT_MODELS } from '@packrat/api/utils/ai/models';
import { createPerplexityAIProvider } from '@packrat/api/utils/ai/provider';
import type { Env } from '@packrat/api/utils/env-validation';
import { getEnv } from '@packrat/api/utils/env-validation';
import { isFunction } from '@packrat/guards';

interface SearchResult {
  answer: string;
  sources: unknown[];
}

const WEB_SEARCH_SYSTEM_PROMPT =
  'You are a helpful research assistant. Provide accurate, up-to-date information with proper citations. Be concise but comprehensive.';

export class AIService {
  private env: Env;
  private guidesRAG: AutoRAG | null = null;

  constructor() {
    this.env = getEnv();
    // Only initialize RAG if AI binding is available (Cloudflare Workers environment)
    if (this.env.AI && isFunction(this.env.AI.autorag)) {
      this.guidesRAG = this.env.AI.autorag(this.env.PACKRAT_GUIDES_RAG_NAME);
    }
  }

  async perplexitySearch(query: string): Promise<SearchResult> {
    const perplexity = createPerplexityAIProvider({
      perplexityApiKey: this.env.PERPLEXITY_API_KEY,
      cloudflareAccountId: this.env.CLOUDFLARE_ACCOUNT_ID,
      cloudflareGatewayId: this.env.CLOUDFLARE_AI_GATEWAY_ID,
      cloudflareApiToken: this.env.CLOUDFLARE_API_TOKEN,
      cloudflareAiBinding: this.env.AI,
    });

    try {
      const { generateText } = await import('ai');
      const resp = await generateText({
        model: perplexity(DEFAULT_MODELS.PERPLEXITY_SEARCH),
        instructions: WEB_SEARCH_SYSTEM_PROMPT,
        prompt: query,
      });

      return { answer: resp.text, sources: resp.sources ?? [] };
    } catch (error) {
      console.error('Search error:', error);
      throw new Error(
        `Search failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        {
          cause: error,
        },
      );
    }
  }

  async searchPackratOutdoorGuidesRAG({
    query,
    limit = 5,
  }: {
    query: string;
    limit?: number;
  }): Promise<
    Omit<AutoRagSearchResponse, 'data'> & {
      data: (AutoRagSearchResponse['data'][0] & { url: string })[];
    }
  > {
    // Return empty results if AI binding is not available (e.g., in test environment)
    if (!this.guidesRAG) {
      return {
        object: 'vector_store.search_results.page' as const,
        search_query: query,
        has_more: false,
        next_page: null,
        data: [],
      };
    }

    const response = await this.guidesRAG.search({
      query,
      max_num_results: limit,
      ranking_options: {
        score_threshold: 0.3,
      },
    });

    const data = response.data.map((item) => ({
      ...item,
      url: this.filenameToUrl(item.filename),
    }));

    return {
      ...response,
      data,
    };
  }
  /**
   * Maps filename in response to URL e.g budget-friendly-family-camping-packing-smart-for-a-memorable-trip.mdx maps to https://guides.packratai.com/guide/budget-friendly-family-camping-packing-smart-for-a-memorable-trip
   * @param filename
   * @returns
   */
  private static readonly MDX_EXT_RE = /\.mdx$/;

  private filenameToUrl(filename: string): string {
    const slug = filename.replace(AIService.MDX_EXT_RE, '').trim();
    const baseUrl = this.env.PACKRAT_GUIDES_BASE_URL;
    return new URL(`guide/${slug}`, baseUrl).toString();
  }
}

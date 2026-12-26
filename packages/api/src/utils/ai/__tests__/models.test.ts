import { describe, expect, it } from 'vitest';
import { DEFAULT_MODELS, PerplexityModels } from '../models';

describe('DEFAULT_MODELS.PERPLEXITY_SEARCH', () => {
  it('uses an Agent API preset, not a legacy Sonar chat-completions model id', () => {
    // @ai-sdk/perplexity v5 posts to /v1/agent, which 400s on "sonar-pro".
    expect(DEFAULT_MODELS.PERPLEXITY_SEARCH).toBe('low');
    expect(Object.values(PerplexityModels)).toEqual(['fast', 'low', 'medium', 'high', 'xhigh']);
  });
});

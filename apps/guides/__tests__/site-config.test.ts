import { siteConfig } from 'guides-app/lib/config';
import { describe, expect, it } from 'vitest';

describe('siteConfig.links', () => {
  it('points Twitter/X and GitHub footer links to live PackRat profiles', () => {
    expect(siteConfig.links.twitter).toBe('https://x.com/packratai');
    expect(siteConfig.links.github).toBe('https://github.com/PackRat-AI/PackRat');
    expect(siteConfig.links.twitter).not.toContain('packratguides');
    expect(siteConfig.links.github).not.toContain('packratguides');
  });
});

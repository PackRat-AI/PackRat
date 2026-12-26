import { describe, expect, it } from 'vitest';
import { packLinkUrl } from '../packLinkUrl';

describe('packLinkUrl', () => {
  it('links a pack to its page on packratai.com', () => {
    expect(packLinkUrl('pack-1')).toBe('https://packratai.com/packs/pack-1');
  });
});

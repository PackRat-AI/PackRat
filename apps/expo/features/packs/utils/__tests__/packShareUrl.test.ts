import { describe, expect, it } from 'vitest';
import { packShareUrl } from '../packShareUrl';

describe('packShareUrl', () => {
  it('links a public pack to its page on packratai.com', () => {
    expect(packShareUrl({ id: 'pack-1', isPublic: true })).toBe(
      'https://packratai.com/packs/pack-1',
    );
  });

  it('gives a private pack no link', () => {
    expect(packShareUrl({ id: 'pack-1', isPublic: false })).toBeNull();
  });
});

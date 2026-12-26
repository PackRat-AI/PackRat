import { describe, expect, it } from 'vitest';
import { publicObjectUrl, sharedItemImageChange } from '../itemImage';

describe('publicObjectUrl', () => {
  it('joins the base and key with one slash', () => {
    expect(publicObjectUrl({ baseUrl: 'https://cdn.example.com/', key: 'u1-a.jpg' })).toBe(
      'https://cdn.example.com/u1-a.jpg',
    );
    expect(publicObjectUrl({ baseUrl: 'https://cdn.example.com', key: 'u1-a.jpg' })).toBe(
      'https://cdn.example.com/u1-a.jpg',
    );
  });
});

describe('sharedItemImageChange', () => {
  it('sends a new upload', () => {
    expect(
      sharedItemImageChange({
        uploadedUrl: 'https://x/a.jpg',
        fieldValue: 'old',
        initialValue: 'old',
      }),
    ).toBe('https://x/a.jpg');
  });

  it('clears a removed photo', () => {
    expect(
      sharedItemImageChange({ uploadedUrl: null, fieldValue: null, initialValue: 'old' }),
    ).toBeNull();
  });

  it('leaves an untouched photo, or no photo, alone', () => {
    expect(
      sharedItemImageChange({ uploadedUrl: null, fieldValue: 'old', initialValue: 'old' }),
    ).toBeUndefined();
    expect(
      sharedItemImageChange({ uploadedUrl: null, fieldValue: null, initialValue: null }),
    ).toBeUndefined();
  });
});

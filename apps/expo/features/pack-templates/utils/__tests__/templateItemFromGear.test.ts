import { describe, expect, it } from 'vitest';
import { templateImageFromGear, templateItemFromGear } from '../templateItemFromGear';

const tent = {
  name: 'Duplex Tent',
  weight: 539,
  weightUnit: 'g' as const,
  category: 'Shelter',
  image: null,
  userId: '42',
  catalogItemId: 7,
};

describe('templateItemFromGear', () => {
  it('adds owned gear once, under its category, neither worn nor consumable', () => {
    expect(templateItemFromGear(tent)).toEqual({
      name: 'Duplex Tent',
      weight: 539,
      weightUnit: 'g',
      quantity: 1,
      category: 'Shelter',
      consumable: false,
      worn: false,
      image: null,
      catalogItemId: 7,
    });
  });

  it('files uncategorized gear under no category and drops a missing catalog link', () => {
    const item = templateItemFromGear({ ...tent, category: null, catalogItemId: null });
    expect(item.category).toBe('');
    expect(item.catalogItemId).toBeUndefined();
  });
});

describe('templateImageFromGear', () => {
  it('keeps a catalog or retailer URL as it is', () => {
    const image = 'https://cdn.example.com/tent.jpg';
    expect(templateImageFromGear({ image, userId: '42' })).toBe(image);
  });

  it('strips the owner prefix from an uploaded photo key', () => {
    expect(templateImageFromGear({ image: '42-abc.jpg', userId: '42' })).toBe('abc.jpg');
  });

  it('keeps a bare uploaded file name', () => {
    expect(templateImageFromGear({ image: 'abc.jpg', userId: '42' })).toBe('abc.jpg');
  });

  it('does not strip a prefix that belongs to another user id', () => {
    expect(templateImageFromGear({ image: '421-abc.jpg', userId: '42' })).toBe('421-abc.jpg');
  });

  it('has no photo when the gear has none', () => {
    expect(templateImageFromGear({ image: null, userId: '42' })).toBeNull();
  });
});

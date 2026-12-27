import { describe, expect, it } from 'vitest';
import { getResponsiveCardWidth, getResponsiveColumns } from '../responsiveLayout';

describe('getResponsiveColumns', () => {
  it('returns 1 column on compact phone widths', () => {
    expect(getResponsiveColumns({ width: 390 })).toBe(1);
    expect(getResponsiveColumns({ width: 679 })).toBe(1);
  });

  it('returns 2 columns on unfolded foldable widths', () => {
    expect(getResponsiveColumns({ width: 680 })).toBe(2);
    expect(getResponsiveColumns({ width: 840 })).toBe(2);
  });

  it('caps columns at maxColumns on wide tablet/desktop widths', () => {
    expect(getResponsiveColumns({ width: 1024 })).toBe(3);
    expect(getResponsiveColumns({ width: 1600 })).toBe(3);
  });

  it('handles non-positive widths safely', () => {
    expect(getResponsiveColumns({ width: 0 })).toBe(1);
    expect(getResponsiveColumns({ width: -100 })).toBe(1);
  });
});

describe('getResponsiveCardWidth', () => {
  it('scales proportionally on compact phones', () => {
    expect(getResponsiveCardWidth({ width: 400 })).toBe(300);
  });

  it('clamps to maxWidth on unfolded foldables and tablets', () => {
    expect(getResponsiveCardWidth({ width: 800 })).toBe(420);
    expect(getResponsiveCardWidth({ width: 1200 })).toBe(420);
  });

  it('returns 0 for non-positive width', () => {
    expect(getResponsiveCardWidth({ width: 0 })).toBe(0);
  });
});

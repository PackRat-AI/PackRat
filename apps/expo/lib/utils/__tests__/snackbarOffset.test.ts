import { describe, expect, it } from 'vitest';
import { appSnackbarBottomOffset, NAVIGATION_BAR_HEIGHT } from '../snackbarOffset';

describe('appSnackbarBottomOffset', () => {
  it('clears the navigation bar and the inset on a tab screen', () => {
    expect(
      appSnackbarBottomOffset({ segments: ['(app)', '(tabs)', 'packs'], bottomInset: 24 }),
    ).toBe(NAVIGATION_BAR_HEIGHT + 24);
  });

  it('clears the bar on a screen nested inside a tab', () => {
    expect(
      appSnackbarBottomOffset({
        segments: ['(app)', '(tabs)', 'profile', 'name'],
        bottomInset: 0,
      }),
    ).toBe(NAVIGATION_BAR_HEIGHT);
  });

  it('clears only the inset on a screen pushed over the tabs', () => {
    expect(appSnackbarBottomOffset({ segments: ['(app)', 'shared-packs'], bottomInset: 24 })).toBe(
      24,
    );
    expect(appSnackbarBottomOffset({ segments: ['auth'], bottomInset: 16 })).toBe(16);
    expect(appSnackbarBottomOffset({ segments: [], bottomInset: 0 })).toBe(0);
  });
});

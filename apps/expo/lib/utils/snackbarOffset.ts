/** Height of the Material 3 navigation bar the tabs render on Android, above the system inset. */
export const NAVIGATION_BAR_HEIGHT = 80;

/**
 * How far the app-wide snackbar sits from the bottom of the window. Material 3 puts a snackbar
 * above the navigation bar, never over it, so on a tab screen it clears the bar; elsewhere it
 * clears the system inset only. `segments` are the router's route segments, e.g.
 * `['(app)', '(tabs)', 'packs']`.
 */
export function appSnackbarBottomOffset({
  segments,
  bottomInset,
}: {
  segments: readonly string[];
  bottomInset: number;
}): number {
  const onTabScreen = segments[0] === '(app)' && segments[1] === '(tabs)';
  return onTabScreen ? NAVIGATION_BAR_HEIGHT + bottomInset : bottomInset;
}

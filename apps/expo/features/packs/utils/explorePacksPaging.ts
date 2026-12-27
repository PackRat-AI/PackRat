import type { PackCategory } from '@packrat/constants';

export const EXPLORE_PAGE_SIZE = 30;

/**
 * Offset of the page after the loaded ones, or undefined once a short (or empty) last page shows
 * the server has nothing more to give.
 */
export function nextExplorePageOffset({
  pages,
  pageSize = EXPLORE_PAGE_SIZE,
}: {
  pages: readonly (readonly unknown[])[];
  pageSize?: number;
}): number | undefined {
  const lastPage = pages.at(-1);
  if (!lastPage || lastPage.length < pageSize) return undefined;
  return pages.length * pageSize;
}

/** The chip row's "all" option means no category filter on the server. */
export function exploreCategoryParam(filter: PackCategory | 'all'): PackCategory | undefined {
  return filter === 'all' ? undefined : filter;
}

/** Trimmed search term, or undefined when there is nothing to search for. */
export function exploreSearchParam(search: string): string | undefined {
  const trimmed = search.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

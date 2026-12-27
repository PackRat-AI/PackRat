import type { PackCategory } from '@packrat/constants';
import * as Sentry from '@sentry/react-native';
import { useInfiniteQuery } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';
import { useDebounce } from 'use-debounce';
import {
  EXPLORE_PAGE_SIZE,
  exploreCategoryParam,
  exploreSearchParam,
  nextExplorePageOffset,
} from '../utils/explorePacksPaging';

/** Prefix of every Explore query key, so one invalidation covers every search and category. */
export const EXPLORE_PACKS_QUERY_KEY = ['explorePacks'] as const;

type ExplorePacksFilters = {
  search?: string;
  category?: PackCategory;
};

/** One page of other people's public packs, newest first. The viewer's own packs live in My Packs. */
export const fetchExplorePacks = async ({
  search,
  category,
  offset,
}: ExplorePacksFilters & { offset: number }) => {
  const { data, error } = await apiClient.packs.explore.get({
    query: { search, category, limit: EXPLORE_PAGE_SIZE, offset },
  });
  if (error) {
    const err = new Error(String(error.value ?? 'Failed to fetch explore packs'));
    Sentry.captureException(err, {
      tags: { feature: 'packs', action: 'fetchExplorePacks' },
      extra: { apiError: error.value, httpStatus: error.status, search, category, offset },
    });
    throw err;
  }
  return data ?? [];
};

export type ExplorePack = Awaited<ReturnType<typeof fetchExplorePacks>>[number];

export function useExplorePacks({
  enabled,
  search,
  category,
}: {
  enabled: boolean;
  search: string;
  category: PackCategory | 'all';
}) {
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();
  const [debouncedSearch] = useDebounce(exploreSearchParam(search), 300);
  const filters: ExplorePacksFilters = {
    search: debouncedSearch,
    category: exploreCategoryParam(category),
  };

  return useInfiniteQuery({
    queryKey: [...EXPLORE_PACKS_QUERY_KEY, filters],
    enabled: isQueryEnabledWithAccessToken && enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchExplorePacks({ ...filters, offset: pageParam }),
    // React Query passes (lastPage, allPages); only the loaded pages decide the next offset.
    getNextPageParam: (...[, pages]) => nextExplorePageOffset({ pages }),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

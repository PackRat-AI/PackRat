import * as Sentry from '@sentry/react-native';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';

export const EXPLORE_PACKS_QUERY_KEY = ['explorePacks'] as const;

/** Other people's public packs, newest first. The viewer's own packs live in My Packs. */
export const fetchExplorePacks = async () => {
  const { data, error } = await apiClient.packs.explore.get({ query: {} });
  if (error) {
    const err = new Error(String(error.value ?? 'Failed to fetch explore packs'));
    Sentry.captureException(err, {
      tags: { feature: 'packs', action: 'fetchExplorePacks' },
      extra: { apiError: error.value, httpStatus: error.status },
    });
    throw err;
  }
  return data ?? [];
};

export function useExplorePacks(enabled: boolean) {
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();

  return useQuery({
    queryKey: EXPLORE_PACKS_QUERY_KEY,
    enabled: isQueryEnabledWithAccessToken && enabled,
    queryFn: fetchExplorePacks,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

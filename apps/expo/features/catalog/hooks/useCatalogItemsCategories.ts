import { CatalogCategoriesResponseSchema } from '@packrat/schemas/catalog';
import * as Sentry from '@sentry/react-native';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';

const getCategories = async (): Promise<string[]> => {
  // Treaty types `limit` as required despite Zod's `.default(10)` — pass it
  // explicitly. Validate the bare `string[]` response with the shared schema
  // rather than casting through unknown.
  const { data, error } = await apiClient.catalog.categories.get({ query: { limit: 10 } });
  if (error) {
    const err = new Error(String(error.value ?? 'Failed to fetch catalog categories'));
    Sentry.captureException(err, {
      tags: { feature: 'catalog', action: 'getCategories' },
      extra: { apiError: error.value, httpStatus: error.status },
    });
    throw err;
  }
  return CatalogCategoriesResponseSchema.parse(data ?? []);
};

export function useCatalogItemsCategories() {
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();

  return useQuery({
    queryKey: ['catalogCategories'],
    queryFn: async () => {
      const cats = await getCategories();
      return ['All', ...cats];
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    enabled: isQueryEnabledWithAccessToken,
  });
}

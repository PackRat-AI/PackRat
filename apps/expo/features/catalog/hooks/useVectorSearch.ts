import { VectorSearchResponseSchema } from '@packrat/schemas/catalog';
import * as Sentry from '@sentry/react-native';
import { useQuery } from '@tanstack/react-query';
import { SessionExpiredError } from 'expo-app/features/auth/lib/session';
import { apiClient } from 'expo-app/lib/api/packrat';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';

export const vectorSearchApi = async ({ query, limit }: { query: string; limit?: number }) => {
  const { data, error } = await apiClient.catalog['vector-search'].get({
    query: {
      q: query,
      // Server has zod defaults for limit/offset; Treaty's inferred query
      // type treats them as required so we forward defaults explicitly.
      limit: limit ?? 10,
      offset: 0,
    },
  });
  if (error) {
    // A rejected sign-in surfaces as the sign-in prompt, not as an error report.
    if (error.status === 401) throw new SessionExpiredError();
    const err = Object.assign(new Error(String(error.value ?? 'Vector search API error')), {
      status: error.status,
    });
    Sentry.captureException(err, {
      tags: { feature: 'catalog', action: 'vectorSearch' },
      extra: { query, limit, apiError: error.value, httpStatus: error.status },
    });
    throw err;
  }
  return VectorSearchResponseSchema.parse(data);
};

export const useVectorSearch = ({ query, limit }: { query: string; limit?: number }) => {
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();

  return useQuery({
    queryKey: ['vectorSearch', query],
    meta: { requiresSession: true },
    enabled: isQueryEnabledWithAccessToken && !!query && query.length > 0,
    queryFn: () => vectorSearchApi({ query, limit }),
  });
};

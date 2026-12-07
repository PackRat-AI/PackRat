import { PackWithWeightsSchema } from '@packrat/schemas/packs';
import * as Sentry from '@sentry/react-native';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { useAuthenticatedQueryToolkit } from 'expo-app/lib/hooks/useAuthenticatedQueryToolkit';

/** The pack is missing, deleted, or someone else's and private — not worth retrying. */
export class PackUnavailableError extends Error {
  constructor(packId: string) {
    super(`Pack ${packId} is unavailable`);
    this.name = 'PackUnavailableError';
  }
}

const fetchPackById = async (id: string) => {
  const { data, error } = await apiClient.packs({ packId: id }).get();
  // Expected for a shared link to a pack made private, so not reported.
  if (error?.status === 404) throw new PackUnavailableError(id);
  if (error) {
    const err = new Error(String(error.value ?? 'Failed to fetch pack'));
    Sentry.captureException(err, {
      tags: { feature: 'packs', action: 'fetchPackById' },
      extra: { packId: id, apiError: error.value, httpStatus: error.status },
    });
    throw err;
  }
  return PackWithWeightsSchema.parse(data);
};

export function usePackDetailsFromApi({ id, enabled }: { id: string; enabled: boolean }) {
  const { isQueryEnabledWithAccessToken } = useAuthenticatedQueryToolkit();

  const { data, ...rest } = useQuery({
    queryKey: ['pack', id],
    queryFn: () => fetchPackById(id),
    enabled: isQueryEnabledWithAccessToken && !!id && enabled,
    retry: (failureCount, error) => !(error instanceof PackUnavailableError) && failureCount < 3,
  });

  return {
    pack: data,
    ...rest,
  };
}

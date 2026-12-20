import * as Sentry from '@sentry/react-native';
import { useMutation } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';

export interface GapAnalysisRequest {
  destination?: string;
  tripType?: string;
  duration?: number;
  startDate?: string;
  endDate?: string;
}

export type GapAnalysisResponse = NonNullable<
  Awaited<ReturnType<ReturnType<typeof apiClient.packs>['gap-analysis']['post']>>['data']
>;

export type GapAnalysisItem = GapAnalysisResponse['gaps'][number];

export const analyzePackGaps = async ({
  packId,
  context,
}: {
  packId: string;
  context?: GapAnalysisRequest;
}): Promise<GapAnalysisResponse> => {
  const { data, error } = await apiClient.packs({ packId })['gap-analysis'].post(context ?? {});
  if (error) {
    const err = new Error(String(error.value ?? 'Failed to analyze pack gaps'));
    Sentry.captureException(err, {
      tags: { feature: 'packs', action: 'analyzePackGaps' },
      extra: { packId, apiError: error.value, httpStatus: error.status },
    });
    throw err;
  }
  if (!data) {
    throw new Error('Empty response from gap analysis');
  }
  return data;
};

export function usePackGapAnalysis() {
  return useMutation({
    mutationFn: ({ packId, context }: { packId: string; context?: GapAnalysisRequest }) =>
      analyzePackGaps({ packId, context }),
  });
}

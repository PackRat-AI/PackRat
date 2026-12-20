import * as Sentry from '@sentry/react-native';
import { useMutation } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { uploadImage } from '../utils';
import type { SelectedImage } from './useImagePicker';

export type AnalyzeImageResponse = NonNullable<
  Awaited<ReturnType<(typeof apiClient.packs)['analyze-image']['post']>>['data']
>;

export type DetectedItemWithMatches = AnalyzeImageResponse[number];
export type DetectedItem = DetectedItemWithMatches['detected'];

export function useImageDetection() {
  return useMutation<
    AnalyzeImageResponse,
    Error,
    { selectedImage: SelectedImage; matchLimit?: number }
  >({
    mutationFn: async ({ selectedImage, matchLimit = 3 }) => {
      const image = await uploadImage({ fileName: selectedImage.fileName, uri: selectedImage.uri });
      if (!image) {
        throw new Error("Couldn't upload image");
      }
      const { data, error } = await apiClient.packs['analyze-image'].post({
        image,
        matchLimit,
      });
      if (error) {
        const err = new Error(String(error.value ?? 'Failed to analyze image'));
        Sentry.captureException(err, {
          tags: { feature: 'packs', action: 'analyzeImage' },
          extra: { matchLimit, apiError: error.value, httpStatus: error.status },
        });
        throw err;
      }
      if (!data) {
        throw new Error('Empty response from image analysis');
      }
      return data;
    },
  });
}

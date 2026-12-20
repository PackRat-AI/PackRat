import { isString, toRecord } from '@packrat/guards';
import * as Sentry from '@sentry/react-native';
import { useMutation } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';

export interface SeasonSuggestionsRequest {
  location: string;
  date: string;
}

export type SeasonSuggestionsResponse = NonNullable<
  Awaited<ReturnType<(typeof apiClient)['season-suggestions']['post']>>['data']
>;

export type PackSuggestion = SeasonSuggestionsResponse['suggestions'][number];

export type SeasonSuggestionItem = PackSuggestion['items'][number];

export class SeasonSuggestionsError extends Error {
  readonly httpStatus: number;
  readonly serverMessage: string;

  constructor({ httpStatus, serverMessage }: { httpStatus: number; serverMessage: string }) {
    super(serverMessage);
    this.name = 'SeasonSuggestionsError';
    this.httpStatus = httpStatus;
    this.serverMessage = serverMessage;
  }
}

function extractServerMessage(value: unknown): string {
  if (isString(value)) return value;
  const rec = toRecord(value);
  if (isString(rec.error)) return rec.error;
  if (isString(rec.message)) return rec.message;
  return 'Failed to generate season suggestions';
}

const generateSeasonSuggestions = async (
  data: SeasonSuggestionsRequest,
): Promise<SeasonSuggestionsResponse> => {
  const { data: result, error } = await apiClient['season-suggestions'].post(data);
  if (error) {
    const httpStatus = error.status ?? 500;
    const serverMessage = extractServerMessage(error.value);
    const err = new SeasonSuggestionsError({ httpStatus, serverMessage });
    Sentry.captureException(err, {
      tags: { feature: 'packs', action: 'generateSeasonSuggestions' },
      extra: {
        location: data.location,
        date: data.date,
        httpStatus,
        serverMessage,
      },
    });
    throw err;
  }
  if (!result) {
    throw new Error('Empty response from season suggestions');
  }
  return result;
};

export function useSeasonSuggestions() {
  return useMutation({
    mutationFn: generateSeasonSuggestions,
    onError: (error) => {
      console.error('Season suggestions error:', error);
    },
  });
}

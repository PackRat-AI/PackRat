import * as Sentry from '@sentry/react-native';
import ImageCacheManager from 'expo-app/lib/utils/ImageCacheManager';
import { useAtom } from 'jotai';
import { nanoid } from 'nanoid';
import { useCallback } from 'react';
import { baseWildlifeHistoryAtom, wildlifeHistoryAtom } from '../atoms/wildlifeAtoms';
import type { IdentificationResult, WildlifeIdentification } from '../types';

export function useWildlifeHistory() {
  const [historyState] = useAtom(wildlifeHistoryAtom);
  const [, setHistory] = useAtom(baseWildlifeHistoryAtom);

  const addIdentification = useCallback(
    async (opts: {
      imageUri: string;
      results: IdentificationResult[];
      location?: WildlifeIdentification['location'];
    }) => {
      const { imageUri, results, location } = opts;
      const entry: WildlifeIdentification = {
        id: nanoid(),
        imageUri,
        timestamp: Date.now(),
        results,
        location,
      };
      setHistory(async (prev) => [entry, ...(await prev)]);
      return entry;
    },
    [setHistory],
  );

  const updateResults = useCallback(
    (id: string, results: IdentificationResult[]) => {
      setHistory(async (prev) =>
        (await prev).map((entry) => (entry.id === id ? { ...entry, results } : entry)),
      );
    },
    [setHistory],
  );

  const deleteIdentification = useCallback(
    (id: string) => {
      setHistory(async (prev) => {
        const history = await prev;
        const entry = history.find((e) => e.id === id);
        if (entry?.imageUri) {
          await ImageCacheManager.clearImage(entry.imageUri).catch((err: unknown) => {
            Sentry.captureException(err, {
              tags: { feature: 'wildlife', action: 'deleteHistoryImage' },
            });
          });
        }
        return history.filter((e) => e.id !== id);
      });
    },
    [setHistory],
  );

  const clearHistory = useCallback(() => {
    setHistory(async (prev) => {
      const history = await prev;
      await Promise.all(
        history.map((entry) =>
          ImageCacheManager.clearImage(entry.imageUri).catch((err: unknown) => {
            Sentry.captureException(err, {
              tags: { feature: 'wildlife', action: 'deleteHistoryImage' },
            });
          }),
        ),
      );
      return [];
    });
  }, [setHistory]);

  return {
    historyState,
    addIdentification,
    updateResults,
    deleteIdentification,
    clearHistory,
  };
}

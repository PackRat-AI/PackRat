import { when } from '@legendapp/state';
import { PackWithWeightsSchema } from '@packrat/schemas/packs';
import * as Sentry from '@sentry/react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { obs } from 'expo-app/lib/store';
import { nanoid } from 'nanoid';
import { useCallback } from 'react';
import { packItemsStore, packItemsSyncState, packsStore, packsSyncState } from '../store';
import { DuplicatePackError } from '../utils/duplicatePackError';
import { createPendingCopyIds, isDefinitiveDuplicateFailure } from '../utils/pendingCopyIds';

/** How long to wait for the synced store to pull the copy down before opening it anyway. */
const STORE_ARRIVAL_TIMEOUT_MS = 5000;

/** Shared across screens so a retry from anywhere replays the same copy id. */
const pendingCopyIds = createPendingCopyIds(() => nanoid());

/**
 * Resolves once the copy and its items are in the synced stores, or after the timeout.
 *
 * The server already created the copy, so writing it into the stores by hand would make the CRUD
 * sync treat it as a local change and PUT it straight back. Pulling it with a sync keeps the stores
 * read-only for this flow. The timeout is a ceiling, not an error: the detail screen reads the
 * seeded `['pack', id]` query until the store catches up, then switches to the owned view.
 */
async function waitForCopyInStore({ packId, itemCount }: { packId: string; itemCount: number }) {
  void packsSyncState.sync();
  void packItemsSyncState.sync();

  const arrived = when(() => {
    if (!obs({ store: packsStore, id: packId }).get()) return false;
    const items = Object.values(packItemsStore.get() ?? {}).filter(
      (item) => item.packId === packId && !item.deleted,
    );
    return items.length >= itemCount;
  });
  const timedOut = new Promise<void>((resolve) => setTimeout(resolve, STORE_ARRIVAL_TIMEOUT_MS));
  await Promise.race([arrived, timedOut]);
}

/**
 * Copies a pack into My Packs on the server (`POST /packs/:packId/duplicate`) and resolves with the
 * copy's id once it is ready to open. Failures reject with a `DuplicatePackError` whose `kind` tells
 * the caller whether to paywall, report the pack as gone, or offer a retry.
 */
export function useDuplicatePack() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async (sourcePackId: string) => {
      const newPackId = pendingCopyIds.idFor(sourcePackId);
      Sentry.addBreadcrumb({
        category: 'packs',
        message: 'Duplicating pack',
        level: 'info',
        data: { sourcePackId, newPackId },
      });

      const { data, error } = await apiClient
        .packs({ packId: sourcePackId })
        .duplicate.post({ id: newPackId });

      if (error || !data) {
        if (isDefinitiveDuplicateFailure(error?.status)) pendingCopyIds.release(sourcePackId);
        const failure = new DuplicatePackError({
          sourcePackId,
          status: error?.status,
          value: error?.value,
        });
        // A pack that went private is an expected outcome, not a bug.
        if (failure.kind === 'failed') {
          Sentry.captureException(failure, {
            tags: { feature: 'packs', action: 'duplicatePack' },
            extra: {
              sourcePackId,
              newPackId,
              httpStatus: failure.httpStatus,
              errorCode: failure.errorCode,
              apiError: error?.value,
            },
          });
        }
        throw failure;
      }

      pendingCopyIds.release(sourcePackId);
      const copy = PackWithWeightsSchema.parse(data);
      queryClient.setQueryData(['pack', copy.id], copy);
      await waitForCopyInStore({ packId: copy.id, itemCount: copy.items?.length ?? 0 });
      return copy.id;
    },
  });

  const { mutateAsync } = mutation;
  const duplicatePack = useCallback(
    (sourcePackId: string) => mutateAsync(sourcePackId),
    [mutateAsync],
  );

  return {
    duplicatePack,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}

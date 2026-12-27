import { showAlert } from '@packrat/ui/src/alert-host';
import * as Sentry from '@sentry/react-native';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useCallback, useRef } from 'react';
import { DuplicatePackError } from '../utils/duplicatePackError';
import { useDuplicatePack } from './useDuplicatePack';

/**
 * Everything a screen needs to offer Duplicate on someone else's pack. Available to every signed-in
 * user; it is not behind a feature flag or early access.
 *
 * `onDuplicated` receives the copy's id once it is in My Packs; the caller decides where to go.
 */
export function useDuplicatePackAction({
  onDuplicated,
}: {
  onDuplicated: (newPackId: string) => void;
}) {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const { duplicatePack, isLoading } = useDuplicatePack();
  // Read at call time, not from a render closure: a sheet or header can hold an old callback.
  const inFlightRef = useRef(false);

  /** Whether a copy is under way right now, as of this call. */
  const isBusy = useCallback(() => inFlightRef.current, []);

  const duplicate = useCallback(
    async (sourcePackId: string) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;

      try {
        const newPackId = await duplicatePack(sourcePackId);
        onDuplicated(newPackId);
      } catch (error) {
        if (error instanceof DuplicatePackError) {
          if (error.kind === 'unavailable') {
            showAlert({ title: t('packs.unavailableTitle'), message: t('packs.unavailableBody') });
            return;
          }
          // `failed` was already reported by useDuplicatePack with its HTTP details.
        } else {
          Sentry.captureException(error, {
            tags: { feature: 'packs', action: 'duplicatePack' },
            extra: { sourcePackId },
          });
        }
        showAlert({
          title: t('packs.duplicateFailedTitle'),
          message: t('packs.duplicateFailedBody'),
        });
      } finally {
        inFlightRef.current = false;
      }
    },
    [duplicatePack, onDuplicated, t],
  );

  return {
    /** Whether to show Duplicate at all. */
    canDuplicate: isAuthenticated,
    isDuplicating: isLoading,
    isBusy,
    duplicate,
  };
}

import { showAlert } from '@packrat/ui/src/alert-host';
import * as Sentry from '@sentry/react-native';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useCallback } from 'react';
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

  const duplicate = useCallback(
    async (sourcePackId: string) => {
      if (isLoading) return;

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
      }
    },
    [isLoading, duplicatePack, onDuplicated, t],
  );

  return {
    /** Whether to show Duplicate at all. */
    canDuplicate: isAuthenticated,
    isDuplicating: isLoading,
    duplicate,
  };
}

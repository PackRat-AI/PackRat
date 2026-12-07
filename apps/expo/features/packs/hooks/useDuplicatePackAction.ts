import { featureAccessKeyForFlag } from '@packrat/config';
import { showAlert } from '@packrat/ui/src/alert-host';
import * as Sentry from '@sentry/react-native';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { isRevenueCatConfigured } from 'expo-app/features/purchases';
import { useFeatureAccess } from 'expo-app/features/purchases/hooks/useFeatureAccess';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { DuplicatePackError } from '../utils/duplicatePackError';
import { useDuplicatePack } from './useDuplicatePack';

export const DUPLICATE_PACKS_FLAG = 'enableDuplicatePacks' as const;
export const DUPLICATE_PACKS_ACCESS_KEY = featureAccessKeyForFlag(DUPLICATE_PACKS_FLAG);

/**
 * Everything a screen needs to offer Duplicate on someone else's pack.
 *
 * Two controls decide it, the same pair every feature ships with: the `enableDuplicatePacks` flag
 * says whether the action exists at all (`canDuplicate`), and the `duplicate-packs` access row says
 * who may use it. A viewer outside the early-access audience sees the action and gets the paywall
 * for it, as `EarlyAccessGate` does for a gated screen. The server enforces the same key, so its
 * `FEATURE_EARLY_ACCESS` refusal routes to the paywall too.
 *
 * `onDuplicated` receives the copy's id once it is in My Packs; the caller decides where to go.
 */
export function useDuplicatePackAction({
  onDuplicated,
}: {
  onDuplicated: (newPackId: string) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const flagEnabled = useFeatureFlag(DUPLICATE_PACKS_FLAG);
  const access = useFeatureAccess(DUPLICATE_PACKS_ACCESS_KEY);
  const { duplicatePack, isLoading } = useDuplicatePack();

  // Matches EarlyAccessGate: a local build without RevenueCat keys lets gated features through.
  const devBypass = __DEV__ && !isRevenueCatConfigured();

  const openPaywall = useCallback(() => {
    router.push({ pathname: '/paywall', params: { featureKey: DUPLICATE_PACKS_ACCESS_KEY } });
  }, [router]);

  const duplicate = useCallback(
    async (sourcePackId: string) => {
      if (isLoading) return;

      if (!devBypass && !access.allowed) {
        if (access.resolved) {
          openPaywall();
        } else {
          showAlert({
            title: t('packs.duplicateFailedTitle'),
            message: t('packs.duplicateCannotVerifyBody'),
          });
        }
        return;
      }

      try {
        const newPackId = await duplicatePack(sourcePackId);
        onDuplicated(newPackId);
      } catch (error) {
        if (error instanceof DuplicatePackError) {
          if (error.kind === 'early-access') {
            openPaywall();
            return;
          }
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
    [
      isLoading,
      devBypass,
      access.allowed,
      access.resolved,
      openPaywall,
      duplicatePack,
      onDuplicated,
      t,
    ],
  );

  return {
    /** Whether to show Duplicate at all. */
    canDuplicate: flagEnabled && isAuthenticated,
    isDuplicating: isLoading,
    duplicate,
  };
}

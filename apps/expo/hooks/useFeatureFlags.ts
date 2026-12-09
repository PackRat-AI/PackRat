import * as Sentry from '@sentry/react-native';
import { useQuery } from '@tanstack/react-query';
import {
  type FeatureFlagKey,
  type FeatureFlagsMap,
  featureFlagsAtom,
  normalizeFlags,
} from 'expo-app/atoms/featureFlagsAtom';
import { apiClient } from 'expo-app/lib/api/packrat';
import { resolveFlagDecision } from 'expo-app/lib/utils/resolveFlagDecision';
import { useAtomValue, useSetAtom } from 'jotai';
import { useEffect } from 'react';
import { Platform } from 'react-native';

export const FEATURE_FLAGS_QUERY_KEY = ['featureFlags', 'config'] as const;

/**
 * The platform name the API targets flags at.
 *
 * Web is deliberately not a targetable platform, so it is sent as-is and the
 * server resolves it globally — the same outcome as omitting it, without this
 * having to know which platforms the server currently targets.
 */
function clientPlatform(): string {
  return Platform.OS;
}

/**
 * Fetches the effective feature-flag map from the API. Cached for 5 minutes —
 * flags change rarely, and a stale read at worst shows/hides a feature a
 * little late, never crashes anything (every key always has a value: the
 * coded default until the server responds).
 */
function useFeatureFlagsQuery() {
  return useQuery({
    queryKey: FEATURE_FLAGS_QUERY_KEY,
    queryFn: async (): Promise<Record<string, boolean>> => {
      Sentry.addBreadcrumb({
        category: 'featureFlags',
        message: 'Fetching feature-flags config',
        level: 'info',
      });
      try {
        const { data, error } = await apiClient['feature-flags'].get({
          query: { platform: clientPlatform() },
        });
        if (error || !data) throw error ?? new Error('Failed to load feature-flags config');
        return data;
      } catch (error) {
        Sentry.captureException(error, {
          tags: { feature: 'featureFlags', action: 'getConfig' },
        });
        throw error;
      }
    },
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Full effective feature-flag map: server overrides merged over the coded
 * defaults in packages/config. Only known keys are ever applied — an
 * unrecognized or missing key always falls back to its default, so a
 * malformed/partial server response can't accidentally hide a feature.
 *
 * Reads synchronously from a persisted Jotai atom (seeded with the coded
 * defaults), so every call site has a value on the very first render — no
 * loading state to handle. The query updates the atom once it resolves.
 */
export function useFeatureFlags(): FeatureFlagsMap {
  const { data } = useFeatureFlagsQuery();
  const cached = useAtomValue(featureFlagsAtom);
  const setCached = useSetAtom(featureFlagsAtom);

  useEffect(() => {
    if (!data) return;
    // Recompute fresh from the server response on every successful fetch,
    // rather than folding onto the previously cached value, so a flag removed
    // server-side reliably reverts instead of sticking.
    //
    // `normalizeFlags` iterates the build's known keys rather than the response,
    // so an unrecognized server key can't create a flag; a known key the server
    // omits resolves to `false` rather than to its coded default, because the
    // server is authoritative once it has answered and an omitted key is one
    // nobody has decided on.
    setCached(normalizeFlags(data));
  }, [data, setCached]);

  return cached;
}

/**
 * Read one flag. Always returns a boolean: the map is normalized on both the
 * rehydration and fetch paths, and the `?? false` here is a final backstop so
 * the declared return type can never be a lie — an unresolvable flag is off.
 */
export function useFeatureFlag(key: FeatureFlagKey): boolean {
  return useFeatureFlags()[key] ?? false;
}

/**
 * One flag, plus whether its value can be trusted yet. An on value is trusted at once; an off
 * value is only final once the server has answered (or failed to), because on a fresh install the
 * cached map is just the coded defaults. Use it where "off" sends the user away, such as a deep
 * link, so a cold start shows a loading state instead of bouncing before the flags arrive.
 */
export function useResolvedFeatureFlag(key: FeatureFlagKey): {
  enabled: boolean;
  resolved: boolean;
} {
  const cached = useFeatureFlag(key);
  const { data, isError } = useFeatureFlagsQuery();
  // Read a fresh answer straight from the response: the cached map only catches up in an effect,
  // a render later, and deciding on the stale value in between would bounce the user.
  return resolveFlagDecision({
    cached,
    fresh: data ? (normalizeFlags(data)[key] ?? false) : undefined,
    failed: isError,
  });
}

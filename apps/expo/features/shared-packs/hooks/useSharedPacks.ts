import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import type { MyPackInvite, SharedPacksScope } from '../types';
import { isEarlyAccessError, isNotMemberError } from '../utils/errors';
import { sharedPacksTotal } from '../utils/format';
import { withoutMyInvite } from '../utils/membersCache';
import { sharedPacksKeys } from './queryKeys';
import { sharedPacksRequest } from './request';
import { useSharedPacksAvailable } from './useSharedPacksAvailable';

/** Refusals never get better on retry; network and server failures might. */
function retryUnlessRefused({ failureCount, error }: { failureCount: number; error: unknown }) {
  if (isEarlyAccessError(error) || isNotMemberError(error)) return false;
  return failureCount < 2;
}

/** Packs shared with me, or by me, most recently changed first. */
export function useSharedPacksList(scope: SharedPacksScope) {
  const { canQuery } = useSharedPacksAvailable();
  return useQuery({
    queryKey: sharedPacksKeys.list(scope),
    queryFn: () =>
      sharedPacksRequest({
        action: 'listSharedPacks',
        extra: { scope },
        request: () => apiClient['shared-packs'].get({ query: { scope } }),
      }),
    enabled: canQuery,
    retry: (failureCount, error) => retryUnlessRefused({ failureCount, error }),
  });
}

/** Invites addressed to me that I have not answered yet. */
export function useMyPackInvites() {
  const { canQuery } = useSharedPacksAvailable();
  return useQuery({
    queryKey: sharedPacksKeys.invites,
    queryFn: () =>
      sharedPacksRequest({
        action: 'listMyInvites',
        request: () => apiClient['shared-packs'].invites.get(),
      }),
    enabled: canQuery,
    retry: (failureCount, error) => retryUnlessRefused({ failureCount, error }),
  });
}

/** Accept or decline an invite; both refresh the invites and the Shared with me list. */
export function useAnswerPackInvite() {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.invites }),
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('with-me') }),
    ]);

  const accept = useMutation({
    mutationFn: (inviteId: string) =>
      sharedPacksRequest({
        action: 'acceptInvite',
        extra: { inviteId },
        request: () => apiClient['shared-packs'].invites({ inviteId }).accept.post(),
      }),
    onSettled: refresh,
  });

  /** Removes the invite from the cached list straight away; restores it if the server refuses. */
  const decline = useMutation({
    mutationFn: (inviteId: string) =>
      sharedPacksRequest({
        action: 'declineInvite',
        extra: { inviteId },
        request: () => apiClient['shared-packs'].invites({ inviteId }).decline.post(),
      }),
    onMutate: async (inviteId: string) => {
      await queryClient.cancelQueries({ queryKey: sharedPacksKeys.invites });
      const previous = queryClient.getQueryData<MyPackInvite[]>(sharedPacksKeys.invites);
      if (previous) {
        queryClient.setQueryData(
          sharedPacksKeys.invites,
          withoutMyInvite({ invites: previous, inviteId }),
        );
      }
      return { previous };
    },
    // biome-ignore lint/complexity/useMaxParams: TanStack Query passes the rollback snapshot third
    onError: (_error, _inviteId, context) => {
      if (context?.previous) queryClient.setQueryData(sharedPacksKeys.invites, context.previous);
    },
    onSettled: refresh,
  });

  return { accept, decline };
}

/** Joins a pack from an invite-link token. Idempotent on the server. */
export function useJoinSharedPack() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      sharedPacksRequest({
        action: 'joinWithToken',
        request: () => apiClient['shared-packs'].join.post({ token }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sharedPacksKeys.all }),
  });
}

/**
 * How many packs are shared with me and by me together, for the profile. Null while the flag is
 * off, when signed out, or until both lists have loaded.
 */
export function useSharedPacksCount(): number | null {
  const { canQuery } = useSharedPacksAvailable();
  const withMe = useSharedPacksList('with-me');
  const byMe = useSharedPacksList('by-me');
  if (!canQuery) return null;
  return sharedPacksTotal({ withMe: withMe.data, byMe: byMe.data });
}

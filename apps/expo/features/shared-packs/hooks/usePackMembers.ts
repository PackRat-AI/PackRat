import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { useEffect, useRef } from 'react';
import type { PackMemberRole } from '../types';
import { isEarlyAccessError, isNotMemberError } from '../utils/errors';
import { sharedPacksKeys } from './queryKeys';
import { sharedPacksRequest } from './request';
import { useSharedPacksAvailable } from './useSharedPacksAvailable';

/**
 * A pack's owner, members, pending invites, invite link and my role. A 404 means I am not a
 * member (a public pack, or one I left), which callers treat as "not shared with me".
 */
export function usePackMembers({ packId, enabled = true }: { packId: string; enabled?: boolean }) {
  const { canQuery } = useSharedPacksAvailable();
  return useQuery({
    queryKey: sharedPacksKeys.members(packId),
    queryFn: () =>
      sharedPacksRequest({
        action: 'getPackMembers',
        extra: { packId },
        request: () => apiClient.packs({ packId }).members.get(),
      }),
    enabled: canQuery && enabled && Boolean(packId),
    retry: (failureCount, error) =>
      !isNotMemberError(error) && !isEarlyAccessError(error) && failureCount < 2,
  });
}

/** Every change the members sheet can make, each refreshing the members and both lists. */
export function usePackMemberActions(packId: string) {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.members(packId) }),
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('by-me') }),
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('with-me') }),
    ]);

  const invite = useMutation({
    mutationFn: ({ email, role }: { email: string; role: PackMemberRole }) =>
      sharedPacksRequest({
        action: 'createInvite',
        extra: { packId, role },
        request: () => apiClient.packs({ packId }).invites.post({ email, role }),
      }),
    onSettled: refresh,
  });

  const cancelInvite = useMutation({
    mutationFn: (inviteId: string) =>
      sharedPacksRequest({
        action: 'cancelInvite',
        extra: { packId, inviteId },
        request: () => apiClient.packs({ packId }).invites({ inviteId }).delete(),
      }),
    onSettled: refresh,
  });

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: PackMemberRole }) =>
      sharedPacksRequest({
        action: 'updateMemberRole',
        extra: { packId, memberUserId: userId, role },
        request: () => apiClient.packs({ packId }).members({ userId }).patch({ role }),
      }),
    onSettled: refresh,
  });

  /** Removes a member; passing my own id leaves the pack. */
  const removeMember = useMutation({
    mutationFn: (userId: string) =>
      sharedPacksRequest({
        action: 'removeMember',
        extra: { packId, memberUserId: userId },
        request: () => apiClient.packs({ packId }).members({ userId }).delete(),
      }),
    onSettled: refresh,
  });

  /** Creates the invite link, changes its role, or resets it: each call issues a new link. */
  const setInviteLink = useMutation({
    mutationFn: (role: PackMemberRole) =>
      sharedPacksRequest({
        action: 'resetInviteLink',
        extra: { packId, role },
        request: () => apiClient.packs({ packId })['invite-link'].put({ role }),
      }),
    onSettled: refresh,
  });

  const disableInviteLink = useMutation({
    mutationFn: () =>
      sharedPacksRequest({
        action: 'disableInviteLink',
        extra: { packId },
        request: () => apiClient.packs({ packId })['invite-link'].delete(),
      }),
    onSettled: refresh,
  });

  const setEditorsCanInvite = useMutation({
    mutationFn: (editorsCanInvite: boolean) =>
      sharedPacksRequest({
        action: 'updateSharingSettings',
        extra: { packId, editorsCanInvite },
        request: () => apiClient.packs({ packId }).sharing.patch({ editorsCanInvite }),
      }),
    onSettled: refresh,
  });

  const stopSharing = useMutation({
    mutationFn: () =>
      sharedPacksRequest({
        action: 'stopSharing',
        extra: { packId },
        request: () => apiClient.packs({ packId }).sharing.delete(),
      }),
    onSettled: refresh,
  });

  return {
    invite,
    cancelInvite,
    changeRole,
    removeMember,
    setInviteLink,
    disableInviteLink,
    setEditorsCanInvite,
    stopSharing,
  };
}

/** Clears the unseen dot for a shared pack, once per screen visit. */
export function useMarkSharedPackViewed({ packId, active }: { packId: string; active: boolean }) {
  const queryClient = useQueryClient();
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !packId || marked.current === packId) return;
    marked.current = packId;
    sharedPacksRequest({
      action: 'markPackViewed',
      extra: { packId },
      request: () => apiClient.packs({ packId }).viewed.post(),
    })
      .then(() => queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('with-me') }))
      .catch(() => {
        // Reported inside the request when unexpected; a missed dot clear is harmless.
      });
  }, [active, packId, queryClient]);
}

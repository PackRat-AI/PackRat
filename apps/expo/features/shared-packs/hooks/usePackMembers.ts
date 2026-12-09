import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from 'expo-app/lib/api/packrat';
import { useEffect, useRef } from 'react';
import type { PackMemberRole, PackMembersResponse, SharedPackCard } from '../types';
import { isEarlyAccessError, isNotMemberError } from '../utils/errors';
import {
  unshared,
  withEditorsCanInvite,
  withInviteLinkRole,
  withMemberRole,
  withoutInviteLink,
  withoutMember,
  withoutPendingInvite,
  withoutSharedPack,
  withPendingInvite,
} from '../utils/membersCache';
import { sharedPacksKeys } from './queryKeys';
import { sharedPacksRequest } from './request';
import { useSharedPacksAvailable } from './useSharedPacksAvailable';

type MembersSnapshot = { previous: PackMembersResponse | undefined };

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

/** Shared by every members-sheet mutation, so a refresh waits until the last one settles. */
const membersMutationKey = (packId: string) =>
  [...sharedPacksKeys.members(packId), 'change'] as const;

/**
 * Every change the members sheet can make. Each writes its result into the cached members before
 * the server answers, rolls back if the server refuses, and refreshes once nothing else is in
 * flight (an earlier refresh would overwrite a later change still on its way).
 */
export function usePackMemberActions(packId: string) {
  const queryClient = useQueryClient();
  const membersKey = sharedPacksKeys.members(packId);
  const mutationKey = membersMutationKey(packId);

  const refresh = async () => {
    // This mutation still counts as in flight while its onSettled runs.
    if (queryClient.isMutating({ mutationKey }) > 1) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membersKey }),
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('by-me') }),
      queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('with-me') }),
    ]);
  };

  /** onMutate/onError/onSettled for a change that can be shown before the server confirms it. */
  const optimistic = <TVariables>(
    update: (args: { data: PackMembersResponse; variables: TVariables }) => PackMembersResponse,
  ) => ({
    mutationKey,
    onMutate: async (variables: TVariables): Promise<MembersSnapshot> => {
      await queryClient.cancelQueries({ queryKey: membersKey });
      const previous = queryClient.getQueryData<PackMembersResponse>(membersKey);
      if (previous) {
        queryClient.setQueryData<PackMembersResponse>(
          membersKey,
          update({ data: previous, variables }),
        );
      }
      return { previous };
    },
    // biome-ignore lint/complexity/useMaxParams: TanStack Query passes the rollback snapshot third
    onError: (_error: unknown, _variables: TVariables, context: MembersSnapshot | undefined) => {
      if (context?.previous) queryClient.setQueryData(membersKey, context.previous);
    },
    onSettled: refresh,
  });

  // Sending an invite waits for the server: the form shows it sending, and the invite appears once
  // it exists, so nobody expects an email that never went out.
  const invite = useMutation({
    mutationKey,
    mutationFn: ({ email, role }: { email: string; role: PackMemberRole }) =>
      sharedPacksRequest({
        action: 'createInvite',
        extra: { packId, role },
        request: () => apiClient.packs({ packId }).invites.post({ email, role }),
      }),
    onSuccess: (created) => {
      const current = queryClient.getQueryData<PackMembersResponse>(membersKey);
      if (current) {
        queryClient.setQueryData<PackMembersResponse>(
          membersKey,
          withPendingInvite({
            data: current,
            invite: {
              id: created.id,
              email: created.email,
              role: created.role,
              createdAt: created.createdAt,
            },
          }),
        );
      }
    },
    onSettled: refresh,
  });

  const cancelInvite = useMutation({
    ...optimistic<string>(({ data, variables }) =>
      withoutPendingInvite({ data, inviteId: variables }),
    ),
    mutationFn: (inviteId: string) =>
      sharedPacksRequest({
        action: 'cancelInvite',
        extra: { packId, inviteId },
        request: () => apiClient.packs({ packId }).invites({ inviteId }).delete(),
      }),
  });

  const changeRole = useMutation({
    ...optimistic<{ userId: string; role: PackMemberRole }>(({ data, variables }) =>
      withMemberRole({ data, ...variables }),
    ),
    mutationFn: ({ userId, role }: { userId: string; role: PackMemberRole }) =>
      sharedPacksRequest({
        action: 'updateMemberRole',
        extra: { packId, memberUserId: userId, role },
        request: () => apiClient.packs({ packId }).members({ userId }).patch({ role }),
      }),
  });

  /** The owner removes someone else. Leaving is `leave`. */
  const removeMember = useMutation({
    ...optimistic<string>(({ data, variables }) => withoutMember({ data, userId: variables })),
    mutationFn: (userId: string) =>
      sharedPacksRequest({
        action: 'removeMember',
        extra: { packId, memberUserId: userId },
        request: () => apiClient.packs({ packId }).members({ userId }).delete(),
      }),
  });

  /**
   * Leaves the pack. Waits for the server, since the caller navigates away on success. Afterwards
   * the pack's members are dropped rather than refetched: I am no longer allowed to read them.
   */
  const leave = useMutation({
    mutationFn: (myUserId: string) =>
      sharedPacksRequest({
        action: 'leavePack',
        extra: { packId },
        request: () => apiClient.packs({ packId }).members({ userId: myUserId }).delete(),
      }),
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: sharedPacksKeys.list('with-me') });
      queryClient.setQueryData<SharedPackCard[]>(sharedPacksKeys.list('with-me'), (packs) =>
        packs ? withoutSharedPack({ packs, packId }) : packs,
      );
      await queryClient.cancelQueries({ queryKey: membersKey });
      queryClient.removeQueries({ queryKey: membersKey });
      void queryClient.invalidateQueries({ queryKey: sharedPacksKeys.list('with-me') });
    },
  });

  /** Creates the invite link, changes its role, or resets it: each call issues a new link. */
  const setInviteLink = useMutation({
    ...optimistic<PackMemberRole>(({ data, variables }) =>
      withInviteLinkRole({ data, role: variables }),
    ),
    mutationFn: (role: PackMemberRole) =>
      sharedPacksRequest({
        action: 'resetInviteLink',
        extra: { packId, role },
        request: () => apiClient.packs({ packId })['invite-link'].put({ role }),
      }),
  });

  const disableInviteLink = useMutation({
    ...optimistic<void>(({ data }) => withoutInviteLink(data)),
    mutationFn: () =>
      sharedPacksRequest({
        action: 'disableInviteLink',
        extra: { packId },
        request: () => apiClient.packs({ packId })['invite-link'].delete(),
      }),
  });

  const setEditorsCanInvite = useMutation({
    ...optimistic<boolean>(({ data, variables }) =>
      withEditorsCanInvite({ data, editorsCanInvite: variables }),
    ),
    mutationFn: (editorsCanInvite: boolean) =>
      sharedPacksRequest({
        action: 'updateSharingSettings',
        extra: { packId, editorsCanInvite },
        request: () => apiClient.packs({ packId }).sharing.patch({ editorsCanInvite }),
      }),
  });

  const stopSharing = useMutation({
    ...optimistic<void>(({ data }) => unshared(data)),
    mutationFn: () =>
      sharedPacksRequest({
        action: 'stopSharing',
        extra: { packId },
        request: () => apiClient.packs({ packId }).sharing.delete(),
      }),
  });

  return {
    invite,
    cancelInvite,
    changeRole,
    removeMember,
    leave,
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

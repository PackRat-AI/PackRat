import { authPlugin } from '@packrat/api/middleware/auth';
import { enforceFeatureAccess } from '@packrat/api/middleware/featureGate';
import { runAfterResponse } from '@packrat/api/services/push/notifyFeed';
import {
  acceptInvite,
  cancelInvite,
  createInvite,
  declineInvite,
  deliverSharedPackNotifications,
  disableInviteLink,
  getPackMembers,
  joinWithToken,
  listMyInvites,
  listSharedPacks,
  markPackViewed,
  removeMember,
  resetInviteLink,
  SharedPackError,
  type SharedPackNotification,
  stopSharing,
  updateMemberRole,
  updateSharingSettings,
} from '@packrat/api/services/sharedPacks/sharedPacksService';
import { FeatureFlag, featureAccessKeyForFlag } from '@packrat/config';
import {
  CreatePackInviteBodySchema,
  JoinSharedPackBodySchema,
  ListSharedPacksQuerySchema,
  PackRoleBodySchema,
  UpdatePackSharingBodySchema,
} from '@packrat/schemas/sharedPacks';
import { Elysia, status } from 'elysia';
import { z } from 'zod';

const SHARED_PACKS_ACCESS_KEY = featureAccessKeyForFlag(FeatureFlag.EnableSharedPacks);

const docs = (summary: string) => ({
  detail: { tags: ['Shared Packs'], summary, security: [{ bearerAuth: [] }] },
});

/** Translates a domain refusal into its response; anything else propagates to .onError. */
function translate(error: unknown) {
  if (error instanceof SharedPackError) {
    return status(error.httpStatus, { error: error.message, code: error.code });
  }
  throw error;
}

/** Push and email go out after the response, so a slow gateway never delays the app. */
function deliverLater(notifications: SharedPackNotification[]) {
  if (notifications.length === 0) return Promise.resolve();
  return runAfterResponse(() => deliverSharedPackNotifications(notifications));
}

const packParams = z.object({ packId: z.string().min(1) });

/** The Shared Packs screen: lists, my invites, and joining. See docs/features/shared-packs.md. */
export const sharedPacksRoutes = new Elysia({ prefix: '/shared-packs' })
  .use(authPlugin)
  .get(
    '/',
    async ({ query, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      return listSharedPacks({ userId: user.userId, scope: query.scope });
    },
    {
      query: ListSharedPacksQuerySchema,
      isAuthenticated: true,
      ...docs('List packs shared with me, or by me'),
    },
  )
  .get(
    '/invites',
    async ({ user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      return listMyInvites({ userId: user.userId, email: user.email });
    },
    { isAuthenticated: true, ...docs('List pending invites addressed to me') },
  )
  .post(
    '/invites/:inviteId/accept',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        const { notifications, packId } = await acceptInvite({
          inviteId: params.inviteId,
          userId: user.userId,
          email: user.email,
        });
        await deliverLater(notifications);
        return { packId };
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: z.object({ inviteId: z.string().min(1) }),
      isAuthenticated: true,
      ...docs('Accept an invite'),
    },
  )
  .post(
    '/invites/:inviteId/decline',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        await declineInvite({ inviteId: params.inviteId, userId: user.userId, email: user.email });
        return { success: true as const };
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: z.object({ inviteId: z.string().min(1) }),
      isAuthenticated: true,
      ...docs('Decline an invite'),
    },
  )
  .post(
    '/join',
    async ({ body, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        const { notifications, packId, role } = await joinWithToken({
          token: body.token,
          userId: user.userId,
        });
        await deliverLater(notifications);
        return { packId, role };
      } catch (error) {
        return translate(error);
      }
    },
    {
      body: JoinSharedPackBodySchema,
      isAuthenticated: true,
      ...docs('Join a pack from an invite link'),
    },
  );

/** Per-pack sharing: members, invites, the invite link and settings. */
export const packSharingRoutes = new Elysia({ prefix: '/packs' })
  .use(authPlugin)
  .get(
    '/:packId/members',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        return await getPackMembers({ packId: params.packId, userId: user.userId });
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: packParams,
      isAuthenticated: true,
      ...docs('List a pack’s owner, members and invites'),
    },
  )
  .post(
    '/:packId/invites',
    async ({ params, body, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        const { notifications, ...invite } = await createInvite({
          packId: params.packId,
          userId: user.userId,
          email: body.email,
          role: body.role,
        });
        await deliverLater(notifications);
        return status(201, invite);
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: packParams,
      body: CreatePackInviteBodySchema,
      isAuthenticated: true,
      ...docs('Invite someone to a pack by email'),
    },
  )
  .delete(
    '/:packId/invites/:inviteId',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        await cancelInvite({
          packId: params.packId,
          inviteId: params.inviteId,
          userId: user.userId,
        });
        return { success: true as const };
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: packParams.extend({ inviteId: z.string().min(1) }),
      isAuthenticated: true,
      ...docs('Cancel a pending invite'),
    },
  )
  .put(
    '/:packId/invite-link',
    async ({ params, body, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        return await resetInviteLink({
          packId: params.packId,
          userId: user.userId,
          role: body.role,
        });
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: packParams,
      body: PackRoleBodySchema,
      isAuthenticated: true,
      ...docs('Create or reset a pack’s invite link'),
    },
  )
  .delete(
    '/:packId/invite-link',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        await disableInviteLink({ packId: params.packId, userId: user.userId });
        return { success: true as const };
      } catch (error) {
        return translate(error);
      }
    },
    { params: packParams, isAuthenticated: true, ...docs('Turn off a pack’s invite link') },
  )
  .patch(
    '/:packId/members/:userId',
    async ({ params, body, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        return await updateMemberRole({
          packId: params.packId,
          userId: user.userId,
          memberUserId: params.userId,
          role: body.role,
        });
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: packParams.extend({ userId: z.string().min(1) }),
      body: PackRoleBodySchema,
      isAuthenticated: true,
      ...docs('Change a member’s role'),
    },
  )
  .delete(
    '/:packId/members/:userId',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        const { notifications, left } = await removeMember({
          packId: params.packId,
          userId: user.userId,
          memberUserId: params.userId,
        });
        await deliverLater(notifications);
        return { success: true as const, left };
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: packParams.extend({ userId: z.string().min(1) }),
      isAuthenticated: true,
      ...docs('Remove a member, or leave a pack'),
    },
  )
  .patch(
    '/:packId/sharing',
    async ({ params, body, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        return await updateSharingSettings({
          packId: params.packId,
          userId: user.userId,
          editorsCanInvite: body.editorsCanInvite,
        });
      } catch (error) {
        return translate(error);
      }
    },
    {
      params: packParams,
      body: UpdatePackSharingBodySchema,
      isAuthenticated: true,
      ...docs('Change a pack’s sharing settings'),
    },
  )
  .delete(
    '/:packId/sharing',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        const { notifications, removedCount } = await stopSharing({
          packId: params.packId,
          userId: user.userId,
        });
        await deliverLater(notifications);
        return { success: true as const, removedCount };
      } catch (error) {
        return translate(error);
      }
    },
    { params: packParams, isAuthenticated: true, ...docs('Stop sharing a pack') },
  )
  .post(
    '/:packId/viewed',
    async ({ params, user }) => {
      const denied = await enforceFeatureAccess(SHARED_PACKS_ACCESS_KEY, user.userId);
      if (denied) return denied;
      try {
        await markPackViewed({ packId: params.packId, userId: user.userId });
        return { success: true as const };
      } catch (error) {
        return translate(error);
      }
    },
    { params: packParams, isAuthenticated: true, ...docs('Mark a shared pack as seen') },
  );

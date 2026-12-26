import { z } from 'zod';
import { datetimeString } from './utils';

/** See docs/features/shared-packs.md. */
export const PackMemberRoleSchema = z.enum(['editor', 'viewer']);
export const PackRoleSchema = z.enum(['owner', 'editor', 'viewer']);
export const SharedPacksScopeSchema = z.enum(['with-me', 'by-me']);

export const SharedPackPersonSchema = z.object({
  userId: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});

export const SharedPackMemberSchema = SharedPackPersonSchema.extend({
  role: PackMemberRoleSchema,
});

/** One card on the Shared Packs screen. `totalWeight` is in grams, as on pack lists. */
export const SharedPackCardSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  image: z.string().nullable(),
  owner: SharedPackPersonSchema,
  members: z.array(SharedPackMemberSchema),
  memberCount: z.number().int(),
  itemCount: z.number().int(),
  totalWeight: z.number(),
  weightUnit: z.literal('g'),
  updatedAt: datetimeString,
  lastChangedBy: z.object({ userId: z.string(), name: z.string() }).nullable(),
  hasUnseenChanges: z.boolean(),
  myRole: PackRoleSchema,
});

export const ListSharedPacksQuerySchema = z.object({
  scope: SharedPacksScopeSchema.default('with-me'),
});

/** An invite addressed to the signed-in user. */
export const MyPackInviteSchema = z.object({
  id: z.string(),
  role: PackMemberRoleSchema,
  createdAt: datetimeString,
  pack: z.object({ id: z.string(), name: z.string(), itemCount: z.number().int() }),
  invitedBy: SharedPackPersonSchema,
});

/** An invite as the owner sees it in the members sheet. */
export const PendingPackInviteSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: PackMemberRoleSchema,
  createdAt: datetimeString,
});

export const PackInviteLinkSchema = z.object({
  url: z.string(),
  role: PackMemberRoleSchema,
});

export const PackMembersResponseSchema = z.object({
  owner: SharedPackPersonSchema,
  members: z.array(SharedPackMemberSchema),
  /** Only for the owner, or editors when `editorsCanInvite`; otherwise empty. */
  pendingInvites: z.array(PendingPackInviteSchema),
  /** Same visibility as `pendingInvites`; null when hidden or the link is off. */
  inviteLink: PackInviteLinkSchema.nullable(),
  editorsCanInvite: z.boolean(),
  myRole: PackRoleSchema,
});

export const CreatePackInviteBodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  role: PackMemberRoleSchema,
});

export const CreatePackInviteResponseSchema = PendingPackInviteSchema.extend({
  /** True when the address belongs to a PackRat account (notified in-app, not by email). */
  hasAccount: z.boolean(),
});

export const PackRoleBodySchema = z.object({ role: PackMemberRoleSchema });

export const JoinSharedPackBodySchema = z.object({ token: z.string().min(1).max(128) });

export const JoinSharedPackResponseSchema = z.object({
  packId: z.string(),
  role: PackRoleSchema,
});

export const AcceptPackInviteResponseSchema = z.object({ packId: z.string() });

export const UpdatePackSharingBodySchema = z.object({ editorsCanInvite: z.boolean() });

export const UpdatePackSharingResponseSchema = z.object({ editorsCanInvite: z.boolean() });

export type PackMemberRole = z.infer<typeof PackMemberRoleSchema>;
export type PackRole = z.infer<typeof PackRoleSchema>;
export type SharedPacksScope = z.infer<typeof SharedPacksScopeSchema>;
export type SharedPackPerson = z.infer<typeof SharedPackPersonSchema>;
export type SharedPackMember = z.infer<typeof SharedPackMemberSchema>;
export type SharedPackCard = z.infer<typeof SharedPackCardSchema>;
export type MyPackInvite = z.infer<typeof MyPackInviteSchema>;
export type PendingPackInvite = z.infer<typeof PendingPackInviteSchema>;
export type PackInviteLink = z.infer<typeof PackInviteLinkSchema>;
export type PackMembersResponse = z.infer<typeof PackMembersResponseSchema>;

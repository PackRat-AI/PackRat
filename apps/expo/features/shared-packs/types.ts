export type {
  MyPackInvite,
  PackInviteLink,
  PackMemberRole,
  PackMembersResponse,
  PackRole,
  PendingPackInvite,
  SharedPackCard,
  SharedPackMember,
  SharedPackPerson,
  SharedPacksScope,
} from '@packrat/schemas/sharedPacks';

/** Refusal codes the shared-packs API returns in `{ error, code }`. */
export const SHARED_PACK_ERROR_CODES = Object.freeze([
  'PACK_NOT_FOUND',
  'OWNER_ONLY',
  'CANNOT_INVITE',
  'CANNOT_INVITE_SELF',
  'ALREADY_OWNER',
  'ALREADY_MEMBER',
  'ALREADY_INVITED',
  'INVITE_NOT_FOUND',
  'JOIN_LINK_NOT_FOUND',
  'MEMBER_NOT_FOUND',
  'OWNER_CANNOT_LEAVE',
  'FEATURE_EARLY_ACCESS',
] as const);

export type SharedPackErrorCode = (typeof SHARED_PACK_ERROR_CODES)[number];

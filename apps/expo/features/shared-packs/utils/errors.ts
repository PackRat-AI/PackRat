import { isNumber, isObject, isString } from '@packrat/guards';
import { SHARED_PACK_ERROR_CODES, type SharedPackErrorCode } from '../types';

/**
 * A failed shared-packs request, carrying the HTTP status and the API's refusal code so screens
 * can choose copy and recovery without re-reading the raw response.
 */
export class SharedPackRequestError extends Error {
  readonly status: number;
  readonly code: SharedPackErrorCode | null;

  constructor({
    status,
    code,
    message,
  }: {
    status: number;
    code: SharedPackErrorCode | null;
    message: string;
  }) {
    super(message);
    this.name = 'SharedPackRequestError';
    this.status = status;
    this.code = code;
  }
}

function isErrorCode(value: unknown): value is SharedPackErrorCode {
  return isString(value) && (SHARED_PACK_ERROR_CODES as readonly string[]).includes(value);
}

function readField({ value, key }: { value: unknown; key: string }): unknown {
  if (!isObject(value)) return undefined;
  const field: unknown = Reflect.get(value, key);
  return field;
}

/** Builds a `SharedPackRequestError` from an Eden treaty error (`{ status, value }`). */
export function toSharedPackRequestError(error: {
  status: unknown;
  value: unknown;
}): SharedPackRequestError {
  const status = isNumber(error.status) ? error.status : 0;
  const code = readField({ value: error.value, key: 'code' });
  const apiMessage =
    readField({ value: error.value, key: 'error' }) ??
    readField({ value: error.value, key: 'message' });
  return new SharedPackRequestError({
    status,
    code: isErrorCode(code) ? code : null,
    message: isString(apiMessage) ? apiMessage : `Shared packs request failed (${status})`,
  });
}

/** Translation keys for each refusal, plus the fallbacks for validation and unknown failures. */
export const SHARED_PACK_ERROR_KEYS = Object.freeze({
  PACK_NOT_FOUND: 'sharedPacks.errors.packNotFound',
  OWNER_ONLY: 'sharedPacks.errors.ownerOnly',
  CANNOT_INVITE: 'sharedPacks.errors.cannotInvite',
  CANNOT_INVITE_SELF: 'sharedPacks.errors.cannotInviteSelf',
  ALREADY_OWNER: 'sharedPacks.errors.alreadyOwner',
  ALREADY_MEMBER: 'sharedPacks.errors.alreadyMember',
  ALREADY_INVITED: 'sharedPacks.errors.alreadyInvited',
  INVITE_NOT_FOUND: 'sharedPacks.errors.inviteNotFound',
  JOIN_LINK_NOT_FOUND: 'sharedPacks.errors.joinLinkNotFound',
  MEMBER_NOT_FOUND: 'sharedPacks.errors.memberNotFound',
  OWNER_CANNOT_LEAVE: 'sharedPacks.errors.ownerCannotLeave',
  FEATURE_EARLY_ACCESS: 'sharedPacks.errors.earlyAccess',
  validation: 'sharedPacks.errors.invalidEmail',
  generic: 'sharedPacks.errors.generic',
} as const);

export type SharedPackErrorKey =
  (typeof SHARED_PACK_ERROR_KEYS)[keyof typeof SHARED_PACK_ERROR_KEYS];

/** The translation key for any error a shared-packs call can throw. */
export function sharedPackErrorKey(error: unknown): SharedPackErrorKey {
  if (error instanceof SharedPackRequestError) {
    if (error.code) return SHARED_PACK_ERROR_KEYS[error.code];
    if (error.status === 422) return SHARED_PACK_ERROR_KEYS.validation;
  }
  return SHARED_PACK_ERROR_KEYS.generic;
}

/** True for the early-access refusal, which screens answer with an upgrade state, not an alert. */
export function isEarlyAccessError(error: unknown): boolean {
  return error instanceof SharedPackRequestError && error.code === 'FEATURE_EARLY_ACCESS';
}

/** True when the pack is gone or the viewer is not a member: expected, so never reported. */
export function isNotMemberError(error: unknown): boolean {
  return error instanceof SharedPackRequestError && error.status === 404;
}

/** Refusals are answers, not faults; only unexpected failures go to Sentry. */
export function shouldReportSharedPackError(error: unknown): boolean {
  if (!(error instanceof SharedPackRequestError)) return true;
  if (error.code) return false;
  return error.status === 0 || error.status >= 500;
}

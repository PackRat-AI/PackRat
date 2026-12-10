import { describe, expect, it } from 'vitest';
import {
  isEarlyAccessError,
  isNotMemberError,
  SharedPackRequestError,
  sharedPackErrorKey,
  shouldReportSharedPackError,
  toSharedPackRequestError,
} from '../errors';

describe('toSharedPackRequestError', () => {
  it('keeps the status, a known code and the API message', () => {
    const error = toSharedPackRequestError({
      status: 409,
      value: { error: 'Already a member', code: 'ALREADY_MEMBER' },
    });
    expect(error).toBeInstanceOf(SharedPackRequestError);
    expect(error.status).toBe(409);
    expect(error.code).toBe('ALREADY_MEMBER');
    expect(error.message).toBe('Already a member');
  });

  it('drops an unknown code', () => {
    const error = toSharedPackRequestError({ status: 400, value: { error: 'x', code: 'NOPE' } });
    expect(error.code).toBeNull();
  });

  it('falls back to a status message when the body is not an object', () => {
    const error = toSharedPackRequestError({ status: 'boom', value: 'Internal' });
    expect(error.status).toBe(0);
    expect(error.code).toBeNull();
    expect(error.message).toBe('Shared packs request failed (0)');
  });

  it('reads a validation message field', () => {
    const error = toSharedPackRequestError({ status: 422, value: { message: 'bad email' } });
    expect(error.message).toBe('bad email');
  });

  it('handles a null body', () => {
    expect(toSharedPackRequestError({ status: 500, value: null }).message).toBe(
      'Shared packs request failed (500)',
    );
  });
});

describe('sharedPackErrorKey', () => {
  const cases = [
    ['PACK_NOT_FOUND', 'sharedPacks.errors.packNotFound'],
    ['OWNER_ONLY', 'sharedPacks.errors.ownerOnly'],
    ['CANNOT_INVITE', 'sharedPacks.errors.cannotInvite'],
    ['CANNOT_INVITE_SELF', 'sharedPacks.errors.cannotInviteSelf'],
    ['ALREADY_OWNER', 'sharedPacks.errors.alreadyOwner'],
    ['ALREADY_MEMBER', 'sharedPacks.errors.alreadyMember'],
    ['ALREADY_INVITED', 'sharedPacks.errors.alreadyInvited'],
    ['INVITE_NOT_FOUND', 'sharedPacks.errors.inviteNotFound'],
    ['JOIN_LINK_NOT_FOUND', 'sharedPacks.errors.joinLinkNotFound'],
    ['MEMBER_NOT_FOUND', 'sharedPacks.errors.memberNotFound'],
    ['OWNER_CANNOT_LEAVE', 'sharedPacks.errors.ownerCannotLeave'],
    ['FEATURE_EARLY_ACCESS', 'sharedPacks.errors.earlyAccess'],
  ] as const;

  it.each(cases)('maps %s to its own copy', (code, key) => {
    const error = toSharedPackRequestError({ status: 400, value: { error: 'x', code } });
    expect(sharedPackErrorKey(error)).toBe(key);
  });

  it('maps a 422 without a code to the email validation copy', () => {
    const error = toSharedPackRequestError({ status: 422, value: { message: 'x' } });
    expect(sharedPackErrorKey(error)).toBe('sharedPacks.errors.invalidEmail');
  });

  it('maps anything else to the generic copy', () => {
    expect(sharedPackErrorKey(new Error('offline'))).toBe('sharedPacks.errors.generic');
    const serverError = toSharedPackRequestError({ status: 500, value: {} });
    expect(sharedPackErrorKey(serverError)).toBe('sharedPacks.errors.generic');
  });
});

describe('error predicates', () => {
  const earlyAccess = toSharedPackRequestError({
    status: 403,
    value: { error: 'x', code: 'FEATURE_EARLY_ACCESS' },
  });
  const notFound = toSharedPackRequestError({
    status: 404,
    value: { error: 'x', code: 'PACK_NOT_FOUND' },
  });

  it('recognises the early-access refusal only', () => {
    expect(isEarlyAccessError(earlyAccess)).toBe(true);
    expect(isEarlyAccessError(notFound)).toBe(false);
    expect(isEarlyAccessError(new Error('x'))).toBe(false);
  });

  it('treats any 404 as not a member', () => {
    expect(isNotMemberError(notFound)).toBe(true);
    expect(isNotMemberError(earlyAccess)).toBe(false);
    expect(isNotMemberError(new Error('x'))).toBe(false);
  });

  it('reports only unexpected failures', () => {
    expect(shouldReportSharedPackError(new Error('network'))).toBe(true);
    expect(shouldReportSharedPackError(notFound)).toBe(false);
    expect(shouldReportSharedPackError(toSharedPackRequestError({ status: 0, value: null }))).toBe(
      true,
    );
    expect(
      shouldReportSharedPackError(toSharedPackRequestError({ status: 503, value: null })),
    ).toBe(true);
    expect(
      shouldReportSharedPackError(toSharedPackRequestError({ status: 422, value: null })),
    ).toBe(false);
  });
});

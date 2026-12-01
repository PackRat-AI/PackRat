import { describe, expect, it } from 'vitest';
import {
  classifySessionCheck,
  parseAuthMethod,
  REAUTH_PROMPT_COOLDOWN_MS,
  shouldOpenReauthPrompt,
} from '../sessionHealth';

describe('classifySessionCheck', () => {
  it('treats a returned session as valid', () => {
    expect(classifySessionCheck({ data: { session: { token: 't' } }, error: null })).toBe('valid');
  });

  it('treats a successful response without a session as expired', () => {
    expect(classifySessionCheck({ data: null, error: null })).toBe('expired');
    expect(classifySessionCheck({ data: { session: null } })).toBe('expired');
  });

  it('treats 401 and 403 as expired', () => {
    expect(classifySessionCheck({ data: null, error: { status: 401 } })).toBe('expired');
    expect(classifySessionCheck({ data: null, error: { status: 403 } })).toBe('expired');
  });

  it('never treats network failures or server errors as expired', () => {
    expect(classifySessionCheck({ thrown: new TypeError('Network request failed') })).toBe(
      'unknown',
    );
    expect(classifySessionCheck({ data: null, error: { status: 500 } })).toBe('unknown');
    expect(classifySessionCheck({ data: null, error: { status: 503 } })).toBe('unknown');
    expect(classifySessionCheck({ data: null, error: {} })).toBe('unknown');
  });
});

describe('shouldOpenReauthPrompt', () => {
  const base = { isExpired: true, isOpen: false, lastClosedAt: null, now: 100_000 };

  it('opens for an expired session that has not been prompted', () => {
    expect(shouldOpenReauthPrompt(base)).toBe(true);
  });

  it('stays shut while the session is fine or the sheet is already up', () => {
    expect(shouldOpenReauthPrompt({ ...base, isExpired: false })).toBe(false);
    expect(shouldOpenReauthPrompt({ ...base, isOpen: true })).toBe(false);
  });

  it('waits out the cooldown after the user closes the sheet', () => {
    const closed = base.now - REAUTH_PROMPT_COOLDOWN_MS + 1;
    expect(shouldOpenReauthPrompt({ ...base, lastClosedAt: closed })).toBe(false);
    expect(
      shouldOpenReauthPrompt({ ...base, lastClosedAt: base.now - REAUTH_PROMPT_COOLDOWN_MS }),
    ).toBe(true);
    expect(shouldOpenReauthPrompt({ ...base, lastClosedAt: base.now - 10, cooldownMs: 5 })).toBe(
      true,
    );
  });
});

describe('parseAuthMethod', () => {
  it('accepts the known methods', () => {
    expect(parseAuthMethod('google')).toBe('google');
    expect(parseAuthMethod('apple')).toBe('apple');
    expect(parseAuthMethod('email')).toBe('email');
  });

  it('rejects anything else', () => {
    expect(parseAuthMethod('github')).toBeNull();
    expect(parseAuthMethod('')).toBeNull();
    expect(parseAuthMethod(null)).toBeNull();
    expect(parseAuthMethod(undefined)).toBeNull();
  });
});

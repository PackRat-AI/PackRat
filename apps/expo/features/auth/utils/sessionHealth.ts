import { isNumber } from '@packrat/guards';
/**
 * Pure decisions behind offline-first re-authentication: when a failed session check means the
 * account is really signed out, and when the app may ask the user to sign in again.
 */

/** What a session re-check proved. Only `expired` pauses sync; `unknown` changes nothing. */
export type SessionCheckOutcome = 'valid' | 'expired' | 'unknown';

export type SessionCheckResult =
  | { data?: { session?: unknown } | null; error?: { status?: number } | null }
  | { thrown: unknown };

const DEFINITIVE_REJECTION_STATUSES: ReadonlySet<number> = new Set([401, 403]);

/**
 * Classifies a `getSession()` round trip. A thrown request, a 5xx or any other non-auth error is
 * `unknown` (offline, server trouble): the session may still be good, so nothing is paused. Only
 * a 401/403, or a successful response that carries no session, proves the session is gone.
 */
export function classifySessionCheck(result: SessionCheckResult): SessionCheckOutcome {
  if ('thrown' in result) return 'unknown';
  const { data, error } = result;
  if (error) {
    return isNumber(error.status) && DEFINITIVE_REJECTION_STATUSES.has(error.status)
      ? 'expired'
      : 'unknown';
  }
  return data?.session ? 'valid' : 'expired';
}

/** Several failing requests from one tap must raise one prompt, not a stack of them. */
export const REAUTH_PROMPT_COOLDOWN_MS = 5_000;

/**
 * Whether a server-needing action may open the sign-in sheet. Never while it is already open,
 * and not again within the cooldown after the user closed it, so one action prompts at most once.
 */
export function shouldOpenReauthPrompt({
  isExpired,
  isOpen,
  lastClosedAt,
  now,
  cooldownMs = REAUTH_PROMPT_COOLDOWN_MS,
}: {
  isExpired: boolean;
  isOpen: boolean;
  lastClosedAt: number | null;
  now: number;
  cooldownMs?: number;
}): boolean {
  if (!isExpired || isOpen) return false;
  if (lastClosedAt === null) return true;
  return now - lastClosedAt >= cooldownMs;
}

/** How the account last signed in; the sign-in sheet offers the same method first. */
export type AuthMethod = 'google' | 'apple' | 'email';

const AUTH_METHODS: ReadonlySet<string> = new Set(['google', 'apple', 'email']);

export function parseAuthMethod(value: string | null | undefined): AuthMethod | null {
  return value && AUTH_METHODS.has(value) ? (value as AuthMethod) : null; // safe-cast: membership checked against the literal set above
}

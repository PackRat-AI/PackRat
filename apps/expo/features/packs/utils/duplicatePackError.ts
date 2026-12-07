/**
 * Why a `POST /packs/:packId/duplicate` call failed, reduced to the three outcomes the UI treats
 * differently:
 *
 * - `early-access` — the server's feature gate refused (403 `FEATURE_EARLY_ACCESS`); show the paywall.
 * - `unavailable` — the source pack is gone or no longer public (404); nothing to retry.
 * - `failed` — anything else (network, 5xx, an id clash); worth trying again.
 */
export type DuplicatePackFailure = 'early-access' | 'unavailable' | 'failed';

export const FEATURE_EARLY_ACCESS_CODE = 'FEATURE_EARLY_ACCESS';

function errorCodeOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('code' in value)) return undefined;
  const { code } = value;
  return typeof code === 'string' ? code : undefined;
}

export function classifyDuplicatePackFailure({
  status,
  value,
}: {
  status?: number;
  value?: unknown;
}): DuplicatePackFailure {
  if (status === 403 && errorCodeOf(value) === FEATURE_EARLY_ACCESS_CODE) return 'early-access';
  if (status === 404) return 'unavailable';
  return 'failed';
}

/** Carries the classified failure plus the raw HTTP details for Sentry. */
export class DuplicatePackError extends Error {
  readonly kind: DuplicatePackFailure;
  readonly httpStatus?: number;
  readonly errorCode?: string;

  constructor({
    sourcePackId,
    status,
    value,
  }: {
    sourcePackId: string;
    status?: number;
    value?: unknown;
  }) {
    super(`Failed to duplicate pack ${sourcePackId} (status ${status ?? 'unknown'})`);
    this.name = 'DuplicatePackError';
    this.kind = classifyDuplicatePackFailure({ status, value });
    this.httpStatus = status;
    this.errorCode = errorCodeOf(value);
  }
}

import { isObject, isString } from '@packrat/guards';

/**
 * Why a `POST /packs/:packId/duplicate` call failed, reduced to the two outcomes the UI treats
 * differently:
 *
 * - `unavailable` — the source pack is gone or no longer public (404); nothing to retry.
 * - `failed` — anything else (network, 5xx, an id clash); worth trying again.
 */
export type DuplicatePackFailure = 'unavailable' | 'failed';

function errorCodeOf(value: unknown): string | undefined {
  if (!isObject(value) || !('code' in value)) return undefined;
  const { code } = value;
  return isString(code) ? code : undefined;
}

export function classifyDuplicatePackFailure({
  status,
}: {
  status?: number;
}): DuplicatePackFailure {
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
    this.kind = classifyDuplicatePackFailure({ status });
    this.httpStatus = status;
    this.errorCode = errorCodeOf(value);
  }
}

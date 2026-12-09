import * as Sentry from '@sentry/react-native';
import { shouldReportSharedPackError, toSharedPackRequestError } from '../utils/errors';

type TreatyResult<T> =
  | { data: T; error: null }
  | { data: null; error: { status: unknown; value: unknown } };

/**
 * Runs one shared-packs API call and returns its data, or throws a `SharedPackRequestError`.
 * Refusals (a coded 4xx) are expected answers and are not reported; anything else goes to Sentry
 * with the action, status and code.
 */
export async function sharedPacksRequest<T>({
  action,
  extra,
  request,
}: {
  action: string;
  extra?: Record<string, unknown>;
  request: () => Promise<TreatyResult<T>>;
}): Promise<T> {
  Sentry.addBreadcrumb({ category: 'sharedPacks', message: action, level: 'info', data: extra });
  let result: TreatyResult<T>;
  try {
    result = await request();
  } catch (error) {
    Sentry.captureException(error, { tags: { feature: 'sharedPacks', action }, extra });
    throw error;
  }
  if (result.error) {
    const error = toSharedPackRequestError(result.error);
    if (shouldReportSharedPackError(error)) {
      Sentry.captureException(error, {
        tags: { feature: 'sharedPacks', action },
        extra: { ...extra, httpStatus: error.status, errorCode: error.code },
      });
    }
    throw error;
  }
  return result.data;
}

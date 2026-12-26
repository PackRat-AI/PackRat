import type { SnackbarHandle } from '@packrat/ui/src/snackbar';
import * as Sentry from '@sentry/react-native';
import { useFocusEffect } from 'expo-router';
import { type RefObject, useCallback } from 'react';

/**
 * A snackbar raised by a screen that is closing, shown by the screen it returns to. A full-screen
 * dialog or detail screen that deletes or adds something hands its "Undo" here, because its own
 * snackbar host leaves with it.
 */
export interface PendingSnackbar {
  /** Route group the message is meant for, so an unrelated screen does not show it. */
  scope: string;
  message: string;
  actionLabel?: string;
  onAction?: () => Promise<unknown> | unknown;
  /** Shown if `onAction` throws. */
  failureMessage?: string;
}

let pending: PendingSnackbar | null = null;

export function queueSnackbar(snackbar: PendingSnackbar) {
  pending = snackbar;
}

export function takeSnackbar(scope: string): PendingSnackbar | null {
  if (!pending || pending.scope !== scope) return null;
  const next = pending;
  pending = null;
  return next;
}

/** Shows any snackbar queued for `scope` each time the screen comes into focus. */
export function usePendingSnackbar({
  scope,
  ref,
}: {
  scope: string;
  ref: RefObject<SnackbarHandle | null>;
}) {
  useFocusEffect(
    useCallback(() => {
      const next = takeSnackbar(scope);
      if (!next) return;
      // Let the closing screen's transition finish so the snackbar lands on this one.
      const timer = setTimeout(async () => {
        const result = await ref.current?.show({
          message: next.message,
          actionLabel: next.actionLabel,
        });
        if (result !== 'actionPerformed' || !next.onAction) return;
        try {
          await next.onAction();
        } catch (error) {
          Sentry.captureException(error, { tags: { feature: scope, action: 'snackbarAction' } });
          if (next.failureMessage) void ref.current?.show({ message: next.failureMessage });
        }
      }, 300);
      return () => clearTimeout(timer);
    }, [scope, ref]),
  );
}

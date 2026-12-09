import * as React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Snackbar, type SnackbarHandle } from './snackbar';
import type { SnackbarResult, SnackbarShowOptions } from './snackbar-props';

/**
 * One app-wide snackbar, for a message that has to outlive the screen that raised it: a screen
 * that closes as it finishes something calls `showSnackbar(...)` and the message lands on
 * whichever screen comes up next. Screens that stay put keep their own `Snackbar`.
 */
const hostRef = React.createRef<SnackbarHandle>();

function SnackbarHost({ testID }: { testID: string }) {
  const insets = useSafeAreaInsets();
  return <Snackbar ref={hostRef} testID={testID} bottomOffset={insets.bottom} />;
}

function showSnackbar(options: SnackbarShowOptions): Promise<SnackbarResult> {
  return hostRef.current?.show(options) ?? Promise.resolve('dismissed');
}

export { SnackbarHost, showSnackbar };

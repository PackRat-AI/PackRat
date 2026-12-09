import * as React from 'react';
import { Snackbar, type SnackbarHandle } from './snackbar';
import type { SnackbarResult, SnackbarShowOptions } from './snackbar-props';

/**
 * One app-wide snackbar, for a message that has to outlive the screen that raised it: a screen
 * that closes as it finishes something calls `showSnackbar(...)` and the message lands on
 * whichever screen comes up next. Screens that stay put keep their own `Snackbar`.
 */
const hostRef = React.createRef<SnackbarHandle>();

/** `bottomOffset` keeps it above whatever sits at the bottom: the navigation bar or the inset. */
function SnackbarHost({ testID, bottomOffset }: { testID: string; bottomOffset: number }) {
  return <Snackbar ref={hostRef} testID={testID} bottomOffset={bottomOffset} />;
}

function showSnackbar(options: SnackbarShowOptions): Promise<SnackbarResult> {
  return hostRef.current?.show(options) ?? Promise.resolve('dismissed');
}

export { SnackbarHost, showSnackbar };

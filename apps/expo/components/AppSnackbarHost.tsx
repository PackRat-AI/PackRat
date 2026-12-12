import { SnackbarHost } from '@packrat/ui/src/snackbar-host';
import { testIds } from 'expo-app/lib/testIds';
import { appSnackbarBottomOffset } from 'expo-app/lib/utils/snackbarOffset';
import { useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The app-wide snackbar, kept above the navigation bar on tab screens. */
export function AppSnackbarHost() {
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  return (
    <SnackbarHost
      testID={testIds.app.snackbar}
      bottomOffset={appSnackbarBottomOffset({ segments, bottomInset: insets.bottom })}
    />
  );
}

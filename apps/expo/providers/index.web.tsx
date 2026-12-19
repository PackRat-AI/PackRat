import { ActionSheetProvider } from '@expo/react-native-action-sheet';
import { BottomSheetModalProvider } from '@expo/ui/community/bottom-sheet';
import { AlertHost } from '@packrat/ui/src/alert-host';
import { PortalHost } from '@rn-primitives/portal';
import { ErrorBoundary } from 'expo-app/components/initial/ErrorBoundary';
import type { ReactNode } from 'react';
import 'expo-app/utils/polyfills';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { JotaiProvider } from './JotaiProvider';
import { TanstackProvider } from './TanstackProvider';

/**
 * Web Providers. Drops KeyboardProvider (no web support); keeps
 * BottomSheetModalProvider for inline SheetView and ActionSheetProvider
 * for useActionSheet(). CustomActionSheet wraps its child in
 * React.Children.only — keep the direct child a single element.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary>
      <JotaiProvider>
        <TanstackProvider>
          <SafeAreaProvider>
            <GestureHandlerRootView style={{ flex: 1 }}>
              <ActionSheetProvider useCustomActionSheet>
                <BottomSheetModalProvider>
                  {children}
                  <PortalHost />
                  <AlertHost />
                </BottomSheetModalProvider>
              </ActionSheetProvider>
            </GestureHandlerRootView>
          </SafeAreaProvider>
        </TanstackProvider>
      </JotaiProvider>
    </ErrorBoundary>
  );
}

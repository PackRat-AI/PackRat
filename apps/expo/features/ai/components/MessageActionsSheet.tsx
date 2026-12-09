import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { isFunction } from '@packrat/guards';
import { Sheet, SheetView } from '@packrat/ui/src/bottom-sheet';
import { ListRow } from 'expo-app/components/md3';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import * as React from 'react';

type MessageActionsSheetProps = {
  /** Report is offered only for an answer to a question. */
  canReport: boolean;
  onCopy: () => void;
  onReport: () => void;
};

/** The actions a long-pressed message offers, as an MD3 modal bottom sheet. */
export const MessageActionsSheet = React.forwardRef<BottomSheetModal, MessageActionsSheetProps>(
  function MessageActionsSheet({ canReport, onCopy, onReport }, ref) {
    const { t } = useTranslation();
    const { colors } = useColorScheme();

    const run = (action: () => void) => () => {
      if (ref && !isFunction(ref)) ref.current?.close();
      action();
    };

    return (
      <Sheet
        ref={ref}
        enableDynamicSizing
        enablePanDownToClose
        backgroundStyle={{ backgroundColor: colors.card }}
      >
        <SheetView className="pb-6">
          <ListRow
            icon="content-copy"
            title={t('ai.copy')}
            onPress={run(onCopy)}
            testID={testIds.aiChat.copyAction}
          />
          {canReport ? (
            <ListRow
              icon="flag-outline"
              title={t('ai.report')}
              onPress={run(onReport)}
              testID={testIds.aiChat.reportAction}
            />
          ) : null}
        </SheetView>
      </Sheet>
    );
  },
);

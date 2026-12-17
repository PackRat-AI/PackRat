import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { Sheet, SheetView } from '@packrat/ui/src/bottom-sheet';
import { Text } from '@packrat/ui/src/text';
import { TonalChip } from 'expo-app/components/md3';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { forwardRef } from 'react';
import { View } from 'react-native';
import type { GapAnalysisItem } from '../../hooks/usePackGapAnalysis';

/**
 * Why a suggestion matters, behind the row's info button: the explanation is detail a user asks
 * for, so the list rows stay short (progressive disclosure).
 */
export const GapInfoSheet = forwardRef<BottomSheetModal, { gap: GapAnalysisItem | undefined }>(
  function GapInfoSheet({ gap }, ref) {
    const { t } = useTranslation();
    const { colors } = useColorScheme();

    return (
      <Sheet ref={ref} enableDynamicSizing backgroundStyle={{ backgroundColor: colors.card }}>
        <SheetView className="gap-3 px-6 pb-10">
          <View testID={testIds.gapAnalysis.infoSheet} className="gap-3">
            <Text variant="title3">{gap?.suggestion ?? ''}</Text>
            <Text variant="subhead" className="font-medium text-primary">
              {t('gapAnalysis.whyItMatters')}
            </Text>
            <Text variant="body">{gap?.reason ?? ''}</Text>
            {gap?.worn || gap?.consumable ? (
              <View className="flex-row gap-2 pt-1">
                {gap.worn ? (
                  <TonalChip label={t('gapAnalysis.worn')} icon="tshirt-crew-outline" />
                ) : null}
                {gap.consumable ? (
                  <TonalChip label={t('gapAnalysis.consumable')} icon="food-apple-outline" />
                ) : null}
              </View>
            ) : null}
          </View>
        </SheetView>
      </Sheet>
    );
  },
);

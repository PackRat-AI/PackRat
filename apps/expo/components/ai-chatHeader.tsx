import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { aiModeAtom, localModelStatusAtom } from 'expo-app/features/ai/atoms/aiModeAtoms';
import { AIModeSheet } from 'expo-app/features/ai/components/AIModeSheet';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import { useAtomValue } from 'jotai';
import * as React from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const AI_CHAT_HEADER_HEIGHT = 64;

type AiChatHeaderProps = {
  onClear: () => void;
  canClear: boolean;
};

/**
 * The chat's MD3 small top app bar: back, a title that opens the cloud / on-device sheet (with the
 * current choice beneath it, as Gemini shows its model), and Clear.
 */
export function AiChatHeader({ onClear, canClear }: AiChatHeaderProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const mode = useAtomValue(aiModeAtom);
  const modelStatus = useAtomValue(localModelStatusAtom);
  const enableLocalAI = useFeatureFlag('enableLocalAI');
  const sheetRef = React.useRef<BottomSheetModal>(null);

  const isLoadingModel =
    modelStatus === 'downloading' || modelStatus === 'preparing' || modelStatus === 'checking';

  return (
    <View
      className="absolute left-0 right-0 top-0 z-50"
      style={{ paddingTop: insets.top, backgroundColor: colors.background }}
    >
      <View style={{ height: AI_CHAT_HEADER_HEIGHT }} className="flex-row items-center gap-1 px-1">
        <IconButton
          icon="arrow-left"
          label={t('common.back')}
          onPress={router.back}
          testID={testIds.aiChat.backBtn}
        />
        <Pressable
          className="flex-1 justify-center rounded-full px-3 py-1"
          disabled={!enableLocalAI}
          accessibilityRole="button"
          accessibilityLabel={t('ai.answersFrom')}
          android_ripple={{ color: colors.grey5 }}
          testID={testIds.aiChat.modeBtn}
          onPress={() => {
            Keyboard.dismiss();
            sheetRef.current?.present();
          }}
        >
          <Text variant="title3" numberOfLines={1}>
            {t('ai.packratAI')}
          </Text>
          {enableLocalAI ? (
            <View className="flex-row items-center gap-1">
              <Text variant="footnote" className="text-muted-foreground">
                {mode === 'cloud' ? t('ai.cloud') : t('ai.local')}
              </Text>
              {isLoadingModel ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Icon name="menu-down" size={18} color={colors.grey} />
              )}
            </View>
          ) : null}
        </Pressable>
        <IconButton
          icon="delete-sweep-outline"
          label={t('ai.clearChat')}
          onPress={onClear}
          disabled={!canClear}
          testID={testIds.aiChat.clearBtn}
        />
      </View>
      {enableLocalAI ? <AIModeSheet ref={sheetRef} /> : null}
    </View>
  );
}

/** MD3 standard icon button: a 24dp glyph in a 48dp touch target with a circular ripple. */
function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  testID,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      android_ripple={{ color: colors.grey5, borderless: true, radius: 24 }}
      className="h-12 w-12 items-center justify-center"
      style={{ opacity: disabled ? 0.38 : 1 }}
    >
      <Icon name={icon} size={24} color={colors.foreground} />
    </Pressable>
  );
}

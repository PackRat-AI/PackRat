import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { isFunction } from '@packrat/guards';
import { Sheet, SheetView } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { LinearProgress, ListRow } from 'expo-app/components/md3';
import { useAuthState } from 'expo-app/features/auth/hooks/useAuthState';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import { useAtom, useAtomValue } from 'jotai';
import * as React from 'react';
import { View } from 'react-native';
import type { AIMode } from '../atoms/aiModeAtoms';
import { aiModeAtom, localModelProgressAtom, localModelStatusAtom } from '../atoms/aiModeAtoms';
import { LLAMA_MODEL_SIZE } from '../lib/constants';
import {
  cancelLocalModelDownload,
  downloadLocalModel,
  isAppleIntelligenceAvailable,
  isSlowInferenceDevice,
} from '../lib/localModelManager';

type AIModeSheetProps = object;

/**
 * Where answers come from: PackRat's cloud assistant (needs an account) or the on-device model
 * (offline, no account). An MD3 modal bottom sheet with a radio list; choosing on-device before the
 * model is on the phone shows a card to download it.
 */
export const AIModeSheet = React.forwardRef<BottomSheetModal, AIModeSheetProps>(
  function AIModeSheet(_props, ref) {
    const { colors } = useColorScheme();
    const { t } = useTranslation();
    const { isAuthenticated } = useAuthState();
    const [mode, setMode] = useAtom(aiModeAtom);
    const modelStatus = useAtomValue(localModelStatusAtom);
    const progress = useAtomValue(localModelProgressAtom);
    const [showDownloadCard, setShowDownloadCard] = React.useState(false);

    const isApple = isAppleIntelligenceAvailable();
    const isModelReady = modelStatus === 'ready';
    const isDownloading = modelStatus === 'downloading';
    const isPreparing = modelStatus === 'preparing' || modelStatus === 'checking';
    const isError = modelStatus === 'error';
    const isSlowDevice = !isApple && isSlowInferenceDevice();
    const showSlowDeviceWarning = mode === 'local' && isSlowDevice;
    const size = LLAMA_MODEL_SIZE.replace('~', '');

    React.useEffect(() => {
      if (!isAuthenticated && mode === 'cloud') setMode('local');
    }, [isAuthenticated, mode, setMode]);

    // Once the download finishes, on-device is what the hiker chose, so switch to it.
    React.useEffect(() => {
      if (showDownloadCard && isModelReady) {
        setMode('local');
        setShowDownloadCard(false);
      }
    }, [showDownloadCard, isModelReady, setMode]);

    const close = () => {
      if (ref && !isFunction(ref)) ref.current?.close();
    };

    const handleSelectMode = (selected: AIMode) => {
      if (selected === 'cloud') {
        if (!isAuthenticated) {
          close();
          router.push({ pathname: '/auth', params: { redirectTo: '/ai-chat' } });
          return;
        }
        setShowDownloadCard(false);
        setMode('cloud');
        close();
        return;
      }
      if (!isModelReady) {
        setShowDownloadCard(true);
        return;
      }
      setMode('local');
      // Stays open on the slower devices so the performance note is read before dismissing.
      if (!isSlowDevice) close();
    };

    const localSupporting = (() => {
      if (isDownloading) return t('settings.modelDownloading', { progress });
      if (isPreparing) return t('settings.modelPreparing');
      if (isError) return t('settings.modelError');
      return t('ai.onDeviceSubtitle');
    })();

    return (
      <Sheet
        ref={ref}
        enableDynamicSizing
        enablePanDownToClose
        backgroundStyle={{ backgroundColor: colors.card }}
      >
        <SheetView className="pb-8">
          <Text variant="title3" className="px-6 pt-2 pb-2 font-medium">
            {t('ai.answersFrom')}
          </Text>

          <ListRow
            icon="cloud-outline"
            title={t('ai.cloud')}
            supporting={isAuthenticated ? t('ai.cloudSubtitle') : t('ai.cloudSignInSubtitle')}
            onPress={() => handleSelectMode('cloud')}
            testID={testIds.aiChat.modeCloud}
            trailing={<RadioMark selected={mode === 'cloud'} />}
          />
          <ListRow
            icon="cellphone"
            title={isApple ? t('ai.appleFoundationModel') : t('ai.local')}
            supporting={localSupporting}
            onPress={() => handleSelectMode('local')}
            testID={testIds.aiChat.modeOnDevice}
            trailing={<RadioMark selected={mode === 'local' && isModelReady} />}
          />

          {showDownloadCard && !isModelReady && !isApple ? (
            <View
              className="mx-4 mt-2 gap-3 rounded-xl border border-border p-4"
              style={{ backgroundColor: colors.card }}
              testID={testIds.aiChat.downloadCard}
            >
              <Text variant="body" className="font-medium">
                {t('ai.downloadCardTitle')}
              </Text>
              <Text variant="subhead" className="text-muted-foreground">
                {t('ai.downloadCardBody', { size })}
              </Text>
              {isDownloading ? <LinearProgress value={progress} /> : null}
              <View className="flex-row justify-end">
                {isDownloading ? (
                  <Button
                    variant="text"
                    label={t('settings.cancelDownload')}
                    onPress={cancelLocalModelDownload}
                  />
                ) : (
                  <Button
                    variant="filled"
                    icon="download"
                    label={t('settings.download')}
                    disabled={isPreparing}
                    onPress={() => void downloadLocalModel(isAuthenticated)}
                    testID={testIds.aiChat.downloadModelBtn}
                  />
                )}
              </View>
            </View>
          ) : null}

          {showSlowDeviceWarning ? (
            <View className="mx-4 mt-2 flex-row items-start gap-3 rounded-xl border border-border p-4">
              <Icon name="information-outline" size={20} color={colors.grey} />
              <Text variant="subhead" className="flex-1 text-muted-foreground">
                {t('ai.localInferenceSlowNote')}
              </Text>
            </View>
          ) : null}
        </SheetView>
      </Sheet>
    );
  },
);

/** The trailing MD3 radio mark of a single-choice list row. */
function RadioMark({ selected }: { selected: boolean }) {
  const { colors } = useColorScheme();
  return (
    <Icon
      name={selected ? 'radiobox-marked' : 'radiobox-blank'}
      size={24}
      color={selected ? colors.primary : colors.grey}
    />
  );
}

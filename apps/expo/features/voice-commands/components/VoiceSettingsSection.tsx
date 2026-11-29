import { use$ } from '@legendapp/state/react';
import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { Text } from '@packrat/ui/src/text';
import { Toggle } from '@packrat/ui/src/toggle';
import { Icon } from 'expo-app/components/Icon';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { hasNaturalVoice, openVoiceSettings, requestVoicePermission } from '../lib/voiceIO';
import { isWakeWordAvailable } from '../lib/wakeWord';
import { voiceSettingsStore } from '../store/voiceSettings';
import { hasHandsFreePermissions, turnOnHeadsetShortcut, turnOnWakeWord } from './TripVoiceBar';

/** Settings › Voice: the user's switch for voice commands, and whether answers are spoken. */
export function VoiceSettingsSection() {
  const { t } = useTranslation();
  const flag = useFeatureFlag('enableVoiceCommands');
  const enabled = use$(voiceSettingsStore.enabled);
  const spokenAnswers = use$(voiceSettingsStore.spokenAnswers);
  const wakeWord = use$(voiceSettingsStore.wakeWord);
  const headset = use$(voiceSettingsStore.headsetShortcut) !== false;
  const safetyAlertsSpoken = use$(voiceSettingsStore.safetyAlertsSpoken) !== false;
  const settings = use$(voiceSettingsStore);
  const alertRef = useRef<AlertMethods>(null);
  const { colors } = useColorScheme();
  const naturalVoice = useNaturalVoice();
  if (!flag) return null;
  const speaks = enabled && (spokenAnswers || safetyAlertsSpoken);

  /** Says why PackRat asks before the phone's own prompts appear; straight on when nothing's missing. */
  const turnOnHandsFree = async (turnOn: () => Promise<void>) => {
    if (await hasHandsFreePermissions()) return turnOn();
    alertRef.current?.alert({
      title: t('voiceCommands.wake.permissionsTitle'),
      message: t('voiceCommands.wake.permissionsMessage'),
      materialIcon: { name: 'microphone' },
      buttons: [
        { text: t('voiceCommands.wake.notNow'), style: 'cancel' },
        { text: t('voiceCommands.wake.continue'), style: 'default', onPress: () => void turnOn() },
      ],
    });
  };

  const guidanceSwitches = [
    {
      key: 'guidanceTurns',
      label: t('voiceCommands.settings.guidanceTurns'),
      testID: testIds.voiceCommands.guidanceTurnsToggle,
      on: settings.guidanceTurns !== false,
    },
    {
      key: 'guidanceMilestones',
      label: t('voiceCommands.settings.guidanceMilestones'),
      testID: testIds.voiceCommands.guidanceMilestonesToggle,
      on: settings.guidanceMilestones !== false,
    },
    {
      key: 'guidanceOffRoute',
      label: t('voiceCommands.settings.guidanceOffRoute'),
      testID: testIds.voiceCommands.guidanceOffRouteToggle,
      on: settings.guidanceOffRoute !== false,
    },
    {
      key: 'guidanceVibrateOnly',
      label: t('voiceCommands.settings.guidanceVibrateOnly'),
      testID: testIds.voiceCommands.guidanceVibrateToggle,
      on: settings.guidanceVibrateOnly === true,
    },
  ] as const;

  const setEnabled = (on: boolean) => {
    voiceSettingsStore.enabled.set(on);
    if (on) void requestVoicePermission();
  };

  return (
    <View>
      <Text variant="subhead" className="mb-3">
        {t('voiceCommands.settings.section')}
      </Text>
      <View className="rounded-xl border border-border bg-card">
        <View className="flex-row items-center justify-between gap-4 p-4">
          <View className="flex-1">
            <Text className="font-medium">{t('voiceCommands.settings.enabled')}</Text>
            <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
              {enabled
                ? t('voiceCommands.settings.enabledSubtitle')
                : t('voiceCommands.settings.enabledOffSubtitle')}
            </Text>
          </View>
          <Toggle
            value={enabled}
            onValueChange={setEnabled}
            testID={testIds.voiceCommands.settingsToggle}
          />
        </View>
        {enabled && (
          <View className="flex-row items-center justify-between gap-4 border-t border-border p-4">
            <View className="flex-1">
              <Text className="font-medium">{t('voiceCommands.settings.spokenAnswers')}</Text>
              <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                {spokenAnswers
                  ? t('voiceCommands.settings.spokenAnswersSubtitle')
                  : t('voiceCommands.settings.spokenAnswersOffSubtitle')}
              </Text>
            </View>
            <Toggle
              value={spokenAnswers}
              onValueChange={(on) => voiceSettingsStore.spokenAnswers.set(on)}
              testID={testIds.voiceCommands.spokenAnswersToggle}
            />
          </View>
        )}
        {enabled && (
          <View className="flex-row items-center justify-between gap-4 border-t border-border p-4">
            <View className="flex-1">
              <Text className="font-medium">{t('voiceCommands.settings.safetyAlerts')}</Text>
              <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                {safetyAlertsSpoken
                  ? t('voiceCommands.settings.safetyAlertsSubtitle')
                  : t('voiceCommands.settings.safetyAlertsOffSubtitle')}
              </Text>
            </View>
            <Toggle
              value={safetyAlertsSpoken}
              onValueChange={(on) => voiceSettingsStore.safetyAlertsSpoken.set(on)}
              testID={testIds.voiceCommands.safetyAlertsToggle}
            />
          </View>
        )}
        {speaks && naturalVoice === false && (
          <Pressable
            onPress={() => void openVoiceSettings()}
            android_ripple={{ color: colors.grey4 }}
            accessibilityRole="button"
            className="flex-row items-center justify-between gap-4 border-t border-border p-4"
            testID={testIds.voiceCommands.betterVoiceRow}
          >
            <View className="flex-1">
              <Text className="font-medium">{t('voiceCommands.betterVoice.row')}</Text>
              <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                {t('voiceCommands.betterVoice.rowSubtitle')}
              </Text>
            </View>
            <Icon name="open-in-new" size={20} color={colors.grey} />
          </Pressable>
        )}
        {enabled && isWakeWordAvailable() && (
          <View className="flex-row items-center justify-between gap-4 border-t border-border p-4">
            <View className="flex-1">
              <Text className="font-medium">{t('voiceCommands.settings.wakeWord')}</Text>
              <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                {wakeWord
                  ? t('voiceCommands.settings.wakeWordSubtitle')
                  : t('voiceCommands.settings.wakeWordOffSubtitle')}
              </Text>
            </View>
            <Toggle
              value={wakeWord}
              onValueChange={(on) =>
                on ? void turnOnHandsFree(turnOnWakeWord) : voiceSettingsStore.wakeWord.set(false)
              }
              testID={testIds.voiceCommands.wakeWordToggle}
            />
          </View>
        )}
        {enabled && isWakeWordAvailable() && (
          <View className="flex-row items-center justify-between gap-4 border-t border-border p-4">
            <View className="flex-1">
              <Text className="font-medium">{t('voiceCommands.settings.headset')}</Text>
              <Text variant="footnote" className="mt-0.5 text-muted-foreground" wrap>
                {headset
                  ? t('voiceCommands.settings.headsetSubtitle')
                  : t('voiceCommands.settings.headsetOffSubtitle')}
              </Text>
            </View>
            <Toggle
              value={headset}
              onValueChange={(on) =>
                on
                  ? void turnOnHandsFree(turnOnHeadsetShortcut)
                  : voiceSettingsStore.headsetShortcut.set(false)
              }
              testID={testIds.voiceCommands.headsetToggle}
            />
          </View>
        )}
      </View>
      {enabled && (
        <>
          <Text variant="subhead" className="mb-3 mt-6">
            {t('voiceCommands.settings.guidanceSection')}
          </Text>
          <View className="rounded-xl border border-border bg-card">
            {guidanceSwitches.map((item, index) => (
              <View
                key={item.key}
                className={`flex-row items-center justify-between gap-4 p-4 ${index > 0 ? 'border-t border-border' : ''}`}
              >
                <Text className="flex-1 font-medium">{item.label}</Text>
                <Toggle
                  value={item.on}
                  onValueChange={(on) => voiceSettingsStore[item.key].set(on)}
                  testID={item.testID}
                />
              </View>
            ))}
          </View>
          <Text variant="footnote" className="mt-2 px-1 text-muted-foreground" wrap>
            {settings.guidanceVibrateOnly
              ? t('voiceCommands.settings.guidanceVibrateFooter')
              : t('voiceCommands.settings.guidanceFooter')}
          </Text>
        </>
      )}
      <Alert title="" buttons={[]} ref={alertRef} />
    </View>
  );
}

/** Whether the phone has a higher-quality voice, checked again when the user comes back to PackRat. */
function useNaturalVoice(): boolean | undefined {
  const [natural, setNatural] = useState<boolean>();
  useEffect(() => {
    const check = () => void hasNaturalVoice().then(setNatural);
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => subscription.remove();
  }, []);
  return natural;
}

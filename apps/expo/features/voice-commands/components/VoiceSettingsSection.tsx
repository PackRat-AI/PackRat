import { use$ } from '@legendapp/state/react';
import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { Icon } from 'expo-app/components/Icon';
import { ListRow, SectionFooter, SectionHeader, SwitchRow } from 'expo-app/components/md3';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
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
      <SectionHeader title={t('voiceCommands.settings.section')} />
      <SwitchRow
        icon="microphone-outline"
        title={t('voiceCommands.settings.enabled')}
        supporting={
          enabled
            ? t('voiceCommands.settings.enabledSubtitle')
            : t('voiceCommands.settings.enabledOffSubtitle')
        }
        value={enabled}
        onValueChange={setEnabled}
        testID={testIds.voiceCommands.settingsToggle}
      />
      {enabled && (
        <SwitchRow
          icon="account-voice"
          title={t('voiceCommands.settings.spokenAnswers')}
          supporting={
            spokenAnswers
              ? t('voiceCommands.settings.spokenAnswersSubtitle')
              : t('voiceCommands.settings.spokenAnswersOffSubtitle')
          }
          value={spokenAnswers}
          onValueChange={(on) => voiceSettingsStore.spokenAnswers.set(on)}
          testID={testIds.voiceCommands.spokenAnswersToggle}
        />
      )}
      {enabled && (
        <SwitchRow
          icon="alert-outline"
          title={t('voiceCommands.settings.safetyAlerts')}
          supporting={
            safetyAlertsSpoken
              ? t('voiceCommands.settings.safetyAlertsSubtitle')
              : t('voiceCommands.settings.safetyAlertsOffSubtitle')
          }
          value={safetyAlertsSpoken}
          onValueChange={(on) => voiceSettingsStore.safetyAlertsSpoken.set(on)}
          testID={testIds.voiceCommands.safetyAlertsToggle}
        />
      )}
      {speaks && naturalVoice === false && (
        <ListRow
          icon="waveform"
          title={t('voiceCommands.betterVoice.row')}
          supporting={t('voiceCommands.betterVoice.rowSubtitle')}
          onPress={() => void openVoiceSettings()}
          testID={testIds.voiceCommands.betterVoiceRow}
          trailing={<Icon name="open-in-new" size={24} color={colors.grey} />}
        />
      )}
      {enabled && isWakeWordAvailable() && (
        <SwitchRow
          icon="microphone-message"
          title={t('voiceCommands.settings.wakeWord')}
          supporting={
            wakeWord
              ? t('voiceCommands.settings.wakeWordSubtitle')
              : t('voiceCommands.settings.wakeWordOffSubtitle')
          }
          value={wakeWord}
          onValueChange={(on) =>
            on ? void turnOnHandsFree(turnOnWakeWord) : voiceSettingsStore.wakeWord.set(false)
          }
          testID={testIds.voiceCommands.wakeWordToggle}
        />
      )}
      {enabled && isWakeWordAvailable() && (
        <SwitchRow
          icon="headset"
          title={t('voiceCommands.settings.headset')}
          supporting={
            headset
              ? t('voiceCommands.settings.headsetSubtitle')
              : t('voiceCommands.settings.headsetOffSubtitle')
          }
          value={headset}
          onValueChange={(on) =>
            on
              ? void turnOnHandsFree(turnOnHeadsetShortcut)
              : voiceSettingsStore.headsetShortcut.set(false)
          }
          testID={testIds.voiceCommands.headsetToggle}
        />
      )}
      {enabled && (
        <>
          <SectionHeader title={t('voiceCommands.settings.guidanceSection')} />
          {guidanceSwitches.map((item) => (
            <SwitchRow
              key={item.key}
              title={item.label}
              value={item.on}
              onValueChange={(on) => voiceSettingsStore[item.key].set(on)}
              testID={item.testID}
            />
          ))}
          <SectionFooter>
            {settings.guidanceVibrateOnly
              ? t('voiceCommands.settings.guidanceVibrateFooter')
              : t('voiceCommands.settings.guidanceFooter')}
          </SectionFooter>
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

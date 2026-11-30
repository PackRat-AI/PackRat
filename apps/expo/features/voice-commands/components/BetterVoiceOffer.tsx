import { use$ } from '@legendapp/state/react';
import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { tripStartPromptOpen } from 'expo-app/features/safety-check-in/lib/tripLifecycle';
import type { Trip } from 'expo-app/features/trips/types';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useRef } from 'react';
import { hasNaturalVoice, hasSpoken$, openVoiceSettings } from '../lib/voiceIO';
import { isWakeWordAvailable } from '../lib/wakeWord';
import { voiceSettingsStore } from '../store/voiceSettings';
import { voiceStore } from '../store/voiceStore';

/**
 * Once PackRat has read an answer aloud with only the phone's basic voice, suggests once
 * downloading a more natural one. Waits for the "Hey PackRat" offer and any other prompt first.
 */
export function BetterVoiceOffer({ trip }: { trip: Trip }) {
  const { t } = useTranslation();
  const alertRef = useRef<AlertMethods>(null);
  const spoken = use$(hasSpoken$);
  const offered = use$(voiceSettingsStore.betterVoiceOffered);
  const wakeWord = use$(voiceSettingsStore.wakeWord);
  const wakeWordOffered = use$(voiceSettingsStore.wakeWordOffered);
  const phase = use$(voiceStore.phase);
  const otherPrompt = use$(tripStartPromptOpen);
  const focused = useIsFocused();
  const underway = (trip.status ?? 'planned') === 'in_progress';
  const wakeOfferPending = isWakeWordAvailable() && underway && !wakeWord && !wakeWordOffered;
  const busy = phase === 'listening' || phase === 'confirming' || phase === 'working';

  useEffect(() => {
    if (!spoken || offered || busy || otherPrompt || !focused || wakeOfferPending) return;
    let cancelled = false;
    void hasNaturalVoice().then((natural) => {
      if (cancelled) return;
      voiceSettingsStore.betterVoiceOffered.set(true);
      if (natural) return;
      alertRef.current?.alert({
        title: t('voiceCommands.betterVoice.title'),
        message: t('voiceCommands.betterVoice.message'),
        materialIcon: { name: 'account-voice' },
        buttons: [
          { text: t('voiceCommands.betterVoice.notNow'), style: 'cancel' },
          {
            text: t('voiceCommands.betterVoice.openSettings'),
            style: 'default',
            onPress: () => void openVoiceSettings(),
          },
        ],
      });
    });
    return () => {
      cancelled = true;
    };
  }, [spoken, offered, busy, otherPrompt, focused, wakeOfferPending, t]);

  return <Alert title="" buttons={[]} ref={alertRef} />;
}

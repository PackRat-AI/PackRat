import { use$ } from '@legendapp/state/react';
import { BadgeDot } from '@packrat/ui/src/badge-dot';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import { isAuthed } from 'expo-app/features/auth/store';
import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import { useActiveLocation, useHasAnyUnseenAlert, useLocations } from '../hooks';
import { WeatherIcon } from './WeatherIcon';

export function WeatherTile() {
  const { activeLocation: lastActiveLocation } = useActiveLocation();
  const { t } = useTranslation();
  const { displayTemperature } = useTemperatureUnit();
  const { locationsState } = useLocations();
  const isAuthenticated = use$(isAuthed);
  const hasUnseenAlert = useHasAnyUnseenAlert(
    locationsState.state === 'hasData' ? locationsState.data : [],
  );
  // Weather is sign-in only, so a location or alert cached from an earlier session points at
  // nothing to open.
  const activeLocation = isAuthenticated ? lastActiveLocation : null;
  const hasNewAlert = isAuthenticated && hasUnseenAlert;

  return (
    <HomeRow
      title={t('weather.weather')}
      subtitle={
        activeLocation
          ? `${displayTemperature(activeLocation.temperature)} · ${activeLocation.name}`
          : t('home.rowSubtitles.weather')
      }
      iconElement={
        <WeatherIcon
          condition={activeLocation?.condition || 'partly cloudy'}
          code={activeLocation?.details?.weatherCode}
          isDay={activeLocation?.details?.isDay}
          size={18}
          color="white"
        />
      }
      iconClassName="bg-blue-500"
      accessory={hasNewAlert ? <BadgeDot testID={testIds.weather.homeNewAlertDot} /> : null}
      accessibilityLabel={hasNewAlert ? t('weather.weatherWithNewAlert') : undefined}
      onPress={() => router.push('/weather')}
    />
  );
}

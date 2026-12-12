import { showAlert } from '@packrat/ui/src/alert-host';
import * as Sentry from '@sentry/react-native';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { openPermissionSettings } from 'expo-app/lib/utils/openPermissionSettings';
import { placeNameFromGeocode } from 'expo-app/lib/utils/placeNameFromGeocode';
import * as Location from 'expo-location';
import { useCallback, useState } from 'react';

/**
 * Reads the device position once and names it (town, else region). Asks for location permission
 * first; when it is refused, offers the way to Settings and resolves `null`. A failed read is
 * reported and alerted, and also resolves `null`, so the caller only handles a name.
 */
export function useCurrentPlaceName({ feature }: { feature: string }) {
  const { t } = useTranslation();
  const [isLocating, setIsLocating] = useState(false);

  const locateCurrentPlace = useCallback(async (): Promise<string | null> => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      showAlert({
        title: t('weather.permissionDenied'),
        message: t('weather.permissionDeniedMessage'),
        buttons: [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('weather.openSettings'), onPress: () => void openPermissionSettings('app') },
        ],
      });
      return null;
    }

    setIsLocating(true);
    try {
      Sentry.addBreadcrumb({ category: feature, message: 'Locating device', level: 'info' });
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const [geocode] = await Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
      return placeNameFromGeocode({
        geocode,
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
    } catch (error) {
      Sentry.captureException(error, { tags: { feature, action: 'locateCurrentPlace' } });
      showAlert({ title: t('weather.locationError'), message: t('weather.locationErrorMessage') });
      return null;
    } finally {
      setIsLocating(false);
    }
  }, [feature, t]);

  return { isLocating, locateCurrentPlace };
}

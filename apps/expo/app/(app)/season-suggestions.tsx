import { assertDefined } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import {
  DestinationSearchBar,
  DestinationSearchView,
} from 'expo-app/features/packs/components/DestinationSearchView';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import * as Location from 'expo-location';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';

export default function SeasonSuggestionsScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isLocating, setIsLocating] = useState(false);

  const navigateWithLocation = (locationName: string) => {
    const currentDate = new Date().toISOString().split('T')[0];
    assertDefined(currentDate);
    setIsSearchOpen(false);
    router.push({
      pathname: '/season-suggestions-results',
      params: { location: locationName, date: currentDate },
    });
  };

  const fetchLocationAndNavigate = async () => {
    setIsLocating(true);
    try {
      Sentry.addBreadcrumb({ category: 'seasons', message: 'Locating device', level: 'info' });
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const [geocode] = await Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });

      const locationName =
        geocode?.city ??
        geocode?.region ??
        geocode?.country ??
        `${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)}`;

      navigateWithLocation(locationName);
    } catch (err) {
      Sentry.captureException(err, {
        tags: { feature: 'seasons', action: 'fetchLocationAndNavigate' },
      });
      showAlert({ title: t('weather.locationError'), message: t('weather.locationErrorMessage') });
    } finally {
      setIsLocating(false);
    }
  };

  const handleCurrentLocationPress = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') {
      await fetchLocationAndNavigate();
      return;
    }
    showAlert({
      title: t('weather.permissionDenied'),
      message: t('weather.permissionDeniedMessage'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('weather.openSettings'),
          onPress: () => {
            if (Platform.OS === 'ios') {
              Linking.openURL('app-settings:');
            } else {
              Linking.openSettings();
            }
          },
        },
      ],
    });
  };

  return (
    <>
      <Stack.Screen options={{ ...getAppBarOptions(), title: t('seasons.seasonSuggestions') }} />

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 px-4"
        {...appBarScroll}
      >
        {/* The large title carries its own 16dp inset; cancel the list's px-4. */}
        <View className="-mx-4">
          <TopAppBarLargeTitle title={t('seasons.seasonSuggestions')} />
        </View>
        <View className="gap-6 py-6">
          <Text variant="body" className="text-muted-foreground" wrap>
            {t('seasons.personalizedRecommendations')}
          </Text>
          <DestinationSearchBar onPress={() => setIsSearchOpen(true)} />
        </View>
      </ScrollView>

      <DestinationSearchView
        visible={isSearchOpen}
        isLocating={isLocating}
        onClose={() => setIsSearchOpen(false)}
        onPlaceSelected={navigateWithLocation}
        onCurrentLocationPress={handleCurrentLocationPress}
      />
    </>
  );
}

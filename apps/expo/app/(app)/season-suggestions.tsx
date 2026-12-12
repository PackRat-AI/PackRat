import { assertDefined } from '@packrat/guards';
import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Text } from '@packrat/ui/src/text';
import {
  DestinationSearchBar,
  DestinationSearchView,
} from 'expo-app/features/packs/components/DestinationSearchView';
import { useCurrentPlaceName } from 'expo-app/lib/hooks/useCurrentPlaceName';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

export default function SeasonSuggestionsScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const { isLocating, locateCurrentPlace } = useCurrentPlaceName({ feature: 'seasons' });

  const navigateWithLocation = (locationName: string) => {
    const currentDate = new Date().toISOString().split('T')[0];
    assertDefined(currentDate);
    setIsSearchOpen(false);
    router.push({
      pathname: '/season-suggestions-results',
      params: { location: locationName, date: currentDate },
    });
  };

  const handleCurrentLocationPress = async () => {
    const placeName = await locateCurrentPlace();
    if (placeName) navigateWithLocation(placeName);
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

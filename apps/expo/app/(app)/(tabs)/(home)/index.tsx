'use client';

import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { SearchOverlay } from '@packrat/ui/src/search-overlay';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { Icon } from 'expo-app/components/Icon';
import { AIChatTile } from 'expo-app/features/ai/components/AIChatTile';
import { FeedTile } from 'expo-app/features/feed/components/FeedTile';
import { GuidesTile } from 'expo-app/features/guides/components/GuidesTile';
import { HomeGreeting } from 'expo-app/features/home/components/HomeGreeting';
import { CatalogRow, MyPacksRow, TripsRow } from 'expo-app/features/home/components/HomeNavRows';
import { HomeSectionList } from 'expo-app/features/home/components/HomeSectionList';
import {
  buildHomeSections,
  filterHomeSections,
  HomeRowId,
} from 'expo-app/features/home/utils/homeSections';
import { OfflineMapsTile } from 'expo-app/features/offline-maps/components/OfflineMapsTile';
import { PackTemplatesTile } from 'expo-app/features/pack-templates/components/PackTemplatesTile';
import { useSeasonSuggestionsPrefs } from 'expo-app/features/packs/atoms/seasonSuggestionsAtoms';
import { GearInventoryTile } from 'expo-app/features/packs/components/GearInventoryTile';
import { SeasonSuggestionsTile } from 'expo-app/features/packs/components/SeasonSuggestionsTile';
import { SeasonSuggestionsUnlockSheet } from 'expo-app/features/packs/components/SeasonSuggestionsUnlockSheet';
import { SharedPacksTile } from 'expo-app/features/packs/components/SharedPacksTile';
import { ShoppingListTile } from 'expo-app/features/packs/components/ShoppingListTile';
import { useHasMinimumInventory } from 'expo-app/features/packs/hooks/useHasMinimumInventory';
import { TrailConditionsTile } from 'expo-app/features/trips/components/TrailConditionsTile';
import { WeatherTile } from 'expo-app/features/weather/components/WeatherTile';
import { WildlifeTile } from 'expo-app/features/wildlife/components/WildlifeTile';
import { useFeatureFlags } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { Stack, useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

const ROW_COMPONENTS: Readonly<Record<HomeRowId, ComponentType>> = Object.freeze({
  [HomeRowId.MyPacks]: MyPacksRow,
  [HomeRowId.Weather]: WeatherTile,
  [HomeRowId.Trips]: TripsRow,
  [HomeRowId.TrailConditions]: TrailConditionsTile,
  [HomeRowId.AskPackRatAi]: AIChatTile,
  [HomeRowId.GearInventory]: GearInventoryTile,
  [HomeRowId.SeasonSuggestions]: SeasonSuggestionsTile,
  [HomeRowId.PackTemplates]: PackTemplatesTile,
  [HomeRowId.ShoppingList]: ShoppingListTile,
  [HomeRowId.SharedPacks]: SharedPacksTile,
  [HomeRowId.Guides]: GuidesTile,
  [HomeRowId.Catalog]: CatalogRow,
  [HomeRowId.Feed]: FeedTile,
  [HomeRowId.OfflineMaps]: OfflineMapsTile,
  [HomeRowId.Wildlife]: WildlifeTile,
});

/** Extra words a search can match beyond each row's title. */
const ROW_KEYWORDS: Readonly<Record<HomeRowId, readonly string[]>> = Object.freeze({
  [HomeRowId.MyPacks]: ['packs', 'packing list', 'gear'],
  [HomeRowId.Weather]: ['weather', 'forecast', 'temperature', 'alerts'],
  [HomeRowId.Trips]: ['trips', 'upcoming', 'planned', 'past'],
  [HomeRowId.TrailConditions]: ['trail', 'conditions', 'reports'],
  [HomeRowId.AskPackRatAi]: ['ai', 'chat', 'assistant', 'help'],
  [HomeRowId.GearInventory]: ['gear', 'inventory', 'equipment', 'items'],
  [HomeRowId.SeasonSuggestions]: ['season', 'suggestions', 'seasonal', 'recommendations'],
  [HomeRowId.PackTemplates]: ['templates', 'preset'],
  [HomeRowId.ShoppingList]: ['shopping', 'buy', 'wishlist'],
  [HomeRowId.SharedPacks]: ['shared', 'friends', 'collaborate'],
  [HomeRowId.Guides]: ['guides', 'articles', 'learn'],
  [HomeRowId.Catalog]: ['catalog', 'gear', 'browse', 'products'],
  [HomeRowId.Feed]: ['feed', 'community', 'photos', 'posts'],
  [HomeRowId.OfflineMaps]: ['offline', 'maps', 'download'],
  [HomeRowId.Wildlife]: ['wildlife', 'identify', 'plant', 'bird', 'animal', 'species'],
});

export default function HomeScreen() {
  const [searchValue, setSearchValue] = useState('');
  const unlockSheetRef = useRef<BottomSheetModal>(null);
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const { colors } = useColorScheme();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { hasMinimumItems } = useHasMinimumInventory(20);
  const { announcementSeen } = useSeasonSuggestionsPrefs();
  const featureFlags = useFeatureFlags();

  useEffect(() => {
    if (!isFocused || !hasMinimumItems || announcementSeen) return;
    const timer = setTimeout(() => {
      unlockSheetRef.current?.present();
    }, 500);
    return () => clearTimeout(timer);
  }, [isFocused, hasMinimumItems, announcementSeen]);

  // Recomputed when flags change: they resolve from the server after mount.
  const sections = useMemo(() => buildHomeSections(featureFlags), [featureFlags]);

  const rowTitles = useMemo<Readonly<Record<HomeRowId, string>>>(
    () => ({
      [HomeRowId.MyPacks]: t('home.myPacks'),
      [HomeRowId.Weather]: t('weather.weather'),
      [HomeRowId.Trips]: t('navigation.trips'),
      [HomeRowId.TrailConditions]: t('trips.trailConditions'),
      [HomeRowId.AskPackRatAi]: t('ai.packratAI'),
      [HomeRowId.GearInventory]: t('packs.gearInventory'),
      [HomeRowId.SeasonSuggestions]: t('home.seasonSuggestions'),
      [HomeRowId.PackTemplates]: t('home.packTemplates'),
      [HomeRowId.ShoppingList]: t('home.shoppingList'),
      [HomeRowId.SharedPacks]: t('home.sharedPacks'),
      [HomeRowId.Guides]: t('home.guides'),
      [HomeRowId.Catalog]: t('navigation.catalog'),
      [HomeRowId.Feed]: t('navigation.feed'),
      [HomeRowId.OfflineMaps]: t('home.offlineMaps'),
      [HomeRowId.Wildlife]: t('wildlife.wildlife'),
    }),
    [t],
  );

  const searchTerms = useCallback(
    (row: HomeRowId) => [rowTitles[row], ...ROW_KEYWORDS[row]],
    [rowTitles],
  );

  const searchResults = useMemo(
    () => filterHomeSections({ sections, query: searchValue, searchTerms }),
    [sections, searchValue, searchTerms],
  );

  const sectionTitles = {
    plan: t('home.sections.plan'),
    organize: t('home.sections.organize'),
    explore: t('home.sections.explore'),
  };

  return (
    <>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('navigation.home'),
          headerBackVisible: false,
        }}
      />
      <SearchOverlay
        placeholder={t('home.searchPlaceholder')}
        value={searchValue}
        onChangeText={setSearchValue}
      >
        {searchValue.trim() ? (
          searchResults.length > 0 ? (
            <ScrollView contentContainerClassName="px-4 pb-8" keyboardShouldPersistTaps="handled">
              <HomeSectionList
                sections={searchResults}
                sectionTitles={sectionTitles}
                rowComponents={ROW_COMPONENTS}
              />
            </ScrollView>
          ) : (
            <View className="items-center justify-center p-6">
              <Icon name="file-search-outline" size={48} color={colors.grey} />
              <Text className="mt-4 text-lg font-medium text-foreground">
                {t('home.noResults')}
              </Text>
              <Text className="mt-1 text-center text-sm text-muted-foreground">
                {t('home.tryDifferent')}
              </Text>
            </View>
          )
        ) : (
          <View className="flex-1 items-center justify-center p-4">
            <Text className="text-muted-foreground">{t('home.searchHint')}</Text>
          </View>
        )}
      </SearchOverlay>

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pb-12 pt-2"
        {...appBarScroll}
      >
        {/* The large title carries its own 16dp inset; cancel the content's px-4. */}
        <View className="-mx-4">
          <TopAppBarLargeTitle title={t('navigation.home')} />
        </View>
        <HomeGreeting />
        <HomeSectionList
          sections={sections}
          sectionTitles={sectionTitles}
          rowComponents={ROW_COMPONENTS}
        />
        <AndroidTabBarInsetFix />
      </ScrollView>
      <SeasonSuggestionsUnlockSheet
        ref={unlockSheetRef}
        onExplore={() => router.push('/season-suggestions')}
      />
    </>
  );
}

import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import {
  DestinationSearchView,
  type SavedPlace,
} from 'expo-app/features/packs/components/DestinationSearchView';
import { useLocations } from 'expo-app/features/weather/hooks';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useCurrentPlaceName } from 'expo-app/lib/hooks/useCurrentPlaceName';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

/** The place the chat plans around. Saved weather locations also carry a current temperature. */
export interface ChatLocation {
  name: string;
  temperature?: number;
}

interface LocationContextProps {
  location: ChatLocation | null;
  onChangeLocation: (location: ChatLocation | null) => void;
}

export function LocationContext({ location, onChangeLocation }: LocationContextProps) {
  const { t } = useTranslation();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const { displayTemperature } = useTemperatureUnit();
  const { locationsState } = useLocations();
  const { isLocating, locateCurrentPlace } = useCurrentPlaceName({ feature: 'aiChat' });

  const savedLocations = locationsState.state === 'hasData' ? locationsState.data : [];
  const savedPlaces: SavedPlace[] = savedLocations.map((saved) => ({
    id: String(saved.id),
    name: saved.name,
    supporting: `${displayTemperature(saved.temperature)} · ${saved.condition}`,
  }));

  // Bumped on every close or choice so a current-location lookup that resolves late is dropped.
  const lookupId = useRef(0);

  const closeSearch = () => {
    lookupId.current += 1;
    setIsSearchOpen(false);
  };

  const choose = (next: ChatLocation | null) => {
    closeSearch();
    onChangeLocation(next);
  };

  const handleCurrentLocationPress = async () => {
    const id = ++lookupId.current;
    const name = await locateCurrentPlace();
    if (name && id === lookupId.current) choose({ name });
  };

  const handleSavedPlaceSelected = (place: SavedPlace) => {
    const saved = savedLocations.find((candidate) => String(candidate.id) === place.id);
    if (saved) choose({ name: saved.name, temperature: saved.temperature });
  };

  const label = !location
    ? t('ai.location.addLocation')
    : location.temperature === undefined
      ? location.name
      : `${location.name} · ${displayTemperature(location.temperature)}`;

  return (
    <>
      <View className="flex-row px-4 pb-2 pt-2">
        <AssistChip
          icon={location ? 'map-marker-radius-outline' : 'map-marker-plus-outline'}
          label={label}
          onPress={() => setIsSearchOpen(true)}
          onRemove={location ? () => choose(null) : undefined}
          removeLabel={t('ai.location.removeLocation')}
        />
      </View>
      <DestinationSearchView
        visible={isSearchOpen}
        isLocating={isLocating}
        onClose={closeSearch}
        onPlaceSelected={(address) => choose({ name: address })}
        onCurrentLocationPress={handleCurrentLocationPress}
        savedPlaces={{
          title: t('ai.location.savedLocations'),
          places: savedPlaces,
          onSelect: handleSavedPlaceSelected,
        }}
        testIDs={{
          searchInput: testIds.aiChat.locationSearchInput,
          searchClose: testIds.aiChat.locationSearchClose,
          searchClear: testIds.aiChat.locationSearchClear,
          currentLocation: testIds.aiChat.locationCurrent,
          place: testIds.aiChat.locationPlace,
          savedPlace: testIds.aiChat.locationSaved,
        }}
      />
    </>
  );
}

/**
 * MD3 chip, 32dp with 8dp corners: an assist chip until a place is set, then an input chip whose
 * trailing close icon clears it, as Material's input chips do.
 */
function AssistChip({
  icon,
  label,
  onPress,
  onRemove,
  removeLabel,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  onRemove?: () => void;
  removeLabel: string;
}) {
  const { colors } = useColorScheme();
  return (
    <View className="h-8 flex-row items-center overflow-hidden rounded-lg border border-border">
      <Pressable
        onPress={onPress}
        android_ripple={{ color: colors.grey5 }}
        accessibilityRole="button"
        testID={testIds.aiChat.locationChip}
        className={`h-8 shrink flex-row items-center gap-2 pl-2 ${onRemove ? 'pr-1' : 'pr-4'}`}
      >
        <Icon name={icon} size={18} color={colors.primary} />
        <Text variant="subhead" className="shrink font-medium" numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
      {onRemove ? (
        <Pressable
          onPress={onRemove}
          hitSlop={8}
          android_ripple={{ color: colors.grey5, borderless: true, radius: 14 }}
          accessibilityRole="button"
          accessibilityLabel={removeLabel}
          testID={testIds.aiChat.locationRemove}
          className="h-8 items-center justify-center pl-1 pr-2"
        >
          <Icon name="close" size={18} color={colors.grey} />
        </Pressable>
      ) : null}
    </View>
  );
}

import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import { LocationPicker } from 'expo-app/features/weather/components/LocationPicker';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { WeatherLocation } from '../../weather/types';

interface LocationContextProps {
  location: WeatherLocation | null;
  onSetLocation: (location: WeatherLocation) => void;
}

export function LocationContext({ location, onSetLocation }: LocationContextProps) {
  const { t } = useTranslation();
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const { displayTemperature } = useTemperatureUnit();

  if (!location) {
    return (
      <View className="flex-row px-4 pb-2 pt-2">
        <AssistChip
          icon="map-marker-plus-outline"
          label={t('ai.location.addLocation')}
          onPress={() => router.push('/weather')}
        />
      </View>
    );
  }

  return (
    <>
      <View className="flex-row px-4 pb-2 pt-2">
        <AssistChip
          icon="map-marker-radius-outline"
          label={`${location.name} · ${displayTemperature(location.temperature)}`}
          trailingIcon="menu-down"
          onPress={() => setShowLocationPicker(true)}
        />
      </View>
      <LocationPicker
        open={showLocationPicker}
        onClose={() => setShowLocationPicker(false)}
        subtitle={t('ai.location.chooseLocationContext')}
        onSelect={onSetLocation}
      />
    </>
  );
}

/** MD3 assist chip: 32dp, 8dp corners, outlined, an 18dp leading icon in primary. */
function AssistChip({
  icon,
  label,
  trailingIcon,
  onPress,
}: {
  icon: string;
  label: string;
  trailingIcon?: string;
  onPress: () => void;
}) {
  const { colors } = useColorScheme();
  return (
    <View className="overflow-hidden rounded-lg border border-border">
      <Pressable
        onPress={onPress}
        android_ripple={{ color: colors.grey5 }}
        accessibilityRole="button"
        testID={testIds.aiChat.locationChip}
        className="h-8 flex-row items-center gap-2 pl-2 pr-4"
      >
        <Icon name={icon} size={18} color={colors.primary} />
        <Text variant="subhead" className="font-medium" numberOfLines={1}>
          {label}
        </Text>
        {trailingIcon ? <Icon name={trailingIcon} size={18} color={colors.grey} /> : null}
      </Pressable>
    </View>
  );
}

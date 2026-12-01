import { use$ } from '@legendapp/state/react';
import { sessionExpired } from 'expo-app/features/auth/store';
import { useFeatureFlags } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';

export default function TabLayout() {
  const { t } = useTranslation();
  const featureFlags = useFeatureFlags();
  const { colors } = useColorScheme();
  // A quiet dot on Profile while the sign-in has lapsed; the row inside says what it means.
  const needsSignIn = use$(sessionExpired);

  // A bare Material navigation bar takes its colours from the wallpaper; pin it to the app's M3
  // scheme so the active pill matches every other surface.
  const androidColors =
    Platform.OS === 'android'
      ? {
          backgroundColor: colors.popover,
          indicatorColor: colors.secondary,
          iconColor: { default: colors.grey, selected: colors.secondaryForeground },
          labelStyle: { default: { color: colors.grey }, selected: { color: colors.foreground } },
          rippleColor: colors.grey5,
        }
      : {};

  return (
    <NativeTabs {...androidColors}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Label>{t('navigation.dashboard')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house" src={require('../../../assets/tab-icons/home.png')} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="packs">
        <NativeTabs.Trigger.Label>{t('navigation.packs')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf="backpack"
          src={require('../../../assets/tab-icons/backpack.png')}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="feed" hidden={!featureFlags.enableFeed}>
        <NativeTabs.Trigger.Label>{t('navigation.feed')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf="photo.on.rectangle.angled"
          src={require('../../../assets/tab-icons/community.png')}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="trips" hidden={!featureFlags.enableTrips}>
        <NativeTabs.Trigger.Label>{t('navigation.trips')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="map" src={require('../../../assets/tab-icons/map.png')} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="catalog">
        <NativeTabs.Trigger.Label>{t('navigation.catalog')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf="clipboard"
          src={require('../../../assets/tab-icons/catalog.png')}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Label>{t('navigation.profile')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf="person.circle"
          src={require('../../../assets/tab-icons/profile.png')}
        />
        <NativeTabs.Trigger.Badge hidden={!needsSignIn} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

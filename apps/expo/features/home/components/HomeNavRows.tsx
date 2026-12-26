import { usePacks } from 'expo-app/features/packs/hooks/usePacks';
import { useTrips } from 'expo-app/features/trips/hooks';
import { splitTripsByTiming } from 'expo-app/features/trips/utils/tripDateUtils';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { HomeRow } from './HomeRow';

export function MyPacksRow() {
  const { t } = useTranslation();
  const router = useRouter();
  const packs = usePacks();
  return (
    <HomeRow
      testID={testIds.home.row('my-packs')}
      title={t('home.myPacks')}
      subtitle={
        packs.length === 0 ? t('home.noPacksYet') : t('home.packCount', { count: packs.length })
      }
      icon="bag-personal"
      iconClassName="bg-blue-500"
      onPress={() => router.navigate('/packs')}
    />
  );
}

export function TripsRow() {
  const { t } = useTranslation();
  const router = useRouter();
  const trips = useTrips();
  const upcomingCount = useMemo(() => splitTripsByTiming({ trips }).upcoming.length, [trips]);
  return (
    <HomeRow
      testID={testIds.home.row('trips')}
      title={t('navigation.trips')}
      subtitle={
        upcomingCount === 0
          ? t('home.noUpcomingTrips')
          : t('home.upcomingCount', { count: upcomingCount })
      }
      icon="map"
      iconClassName="bg-green-600"
      onPress={() => router.navigate('/trips')}
    />
  );
}

export function CatalogRow() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <HomeRow
      testID={testIds.home.row('catalog')}
      title={t('navigation.catalog')}
      subtitle={t('home.catalogStatus')}
      icon="store-search"
      iconClassName="bg-gray-500"
      onPress={() => router.navigate('/catalog')}
    />
  );
}

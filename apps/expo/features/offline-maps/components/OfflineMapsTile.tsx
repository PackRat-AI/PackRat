import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { useOfflineAreas } from '../hooks/useOfflineAreas';

/** Home's Offline maps row, with the saved-map count once there is one. Settings keeps its entry too. */
export function OfflineMapsTile() {
  const { t } = useTranslation();
  const router = useRouter();
  const enableOfflineMaps = useFeatureFlag('enableOfflineMaps');
  const areas = useOfflineAreas();
  if (!enableOfflineMaps) return null;
  return (
    <HomeRow
      testID={testIds.offlineMaps.dashboardTile}
      title={t('offlineMaps.title')}
      subtitle={
        areas.length > 0
          ? t('offlineMaps.tileCount', { count: areas.length })
          : t('home.rowSubtitles.offlineMaps')
      }
      icon="download-circle"
      iconClassName="bg-green-700"
      onPress={() => router.push('/offline-maps')}
    />
  );
}

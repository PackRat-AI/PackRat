import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export function TrailConditionsTile() {
  const router = useRouter();
  const { t } = useTranslation();
  const enableTrailConditions = useFeatureFlag('enableTrailConditions');
  if (!enableTrailConditions) return null;
  return (
    <HomeRow
      title={t('trips.trailConditions')}
      subtitle={t('home.rowSubtitles.trailConditions')}
      icon="hiking"
      iconClassName="bg-red-500"
      onPress={() => router.push('/trail-conditions')}
    />
  );
}

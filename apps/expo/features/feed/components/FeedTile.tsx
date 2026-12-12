import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export const FeedTile = () => {
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <HomeRow
      title={t('feed.feed')}
      subtitle={t('home.rowSubtitles.feed')}
      icon="image-multiple"
      iconClassName="bg-teal-600"
      onPress={() => router.push('/(app)/(tabs)/feed')}
    />
  );
};

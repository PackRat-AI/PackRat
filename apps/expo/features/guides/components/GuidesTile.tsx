import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export const GuidesTile = () => {
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <HomeRow
      title={t('guides.guides')}
      subtitle={t('home.rowSubtitles.guides')}
      icon="book-open-variant"
      iconClassName="bg-amber-700"
      onPress={() => router.push('/guides')}
    />
  );
};

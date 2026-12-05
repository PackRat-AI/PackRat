import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export const WildlifeTile = () => {
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <HomeRow
      title={t('wildlife.wildlife')}
      subtitle={t('home.rowSubtitles.wildlife')}
      icon="paw"
      iconClassName="bg-amber-800"
      onPress={() => router.push('/wildlife')}
    />
  );
};

import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export function SharedPacksTile() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <HomeRow
      title={t('packs.sharedPacks')}
      subtitle={t('home.rowSubtitles.sharedPacks')}
      icon="account-multiple"
      iconClassName="bg-sky-500"
      onPress={() => router.push('/shared-packs')}
    />
  );
}

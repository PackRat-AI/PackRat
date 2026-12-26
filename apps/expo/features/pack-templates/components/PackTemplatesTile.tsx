import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { usePackTemplates } from '../hooks';

export function PackTemplatesTile() {
  const router = useRouter();
  const packTemplates = usePackTemplates();
  const { t } = useTranslation();
  return (
    <HomeRow
      testID={testIds.packTemplates.dashboardTile}
      title={t('packTemplates.packTemplates')}
      subtitle={t('home.templateCount', { count: packTemplates.length })}
      icon="file-document-multiple"
      iconClassName="bg-sky-400"
      onPress={() => router.push('/pack-templates')}
    />
  );
}

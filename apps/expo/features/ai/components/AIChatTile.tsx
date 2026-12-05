import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export function AIChatTile() {
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <HomeRow
      testID="dashboard-tile-packrat-ai"
      title={t('ai.packratAI')}
      subtitle={t('home.rowSubtitles.ai')}
      icon="message"
      iconClassName="bg-purple-500"
      onPress={() => router.push({ pathname: '/ai-chat', params: { contextType: 'general' } })}
    />
  );
}

import { BottomSheetScrollView } from '@expo/ui/community/bottom-sheet';
import { Sheet, useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { ListRow, SectionHeader } from 'expo-app/components/md3';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { Linking, View } from 'react-native';
import type { ToolInvocation } from '../types';
import { ToolCard } from './ToolCard';

type WebSearchToolInput = {
  query: string;
};

type WebSearchToolOutput =
  | {
      data: {
        query: string;
        answer: string;
        sources: Array<{
          type: string;
          sourceType: string;
          id: string;
          url: string;
        }>;
      };
      success: true;
    }
  | {
      success: false;
      error: string;
    };

export type WebSearchTool = {
  type: 'tool-webSearchTool';
} & ToolInvocation<WebSearchToolInput, WebSearchToolOutput>;

interface WebSearchGenerativeUIProps {
  toolInvocation: WebSearchTool;
}

export function WebSearchGenerativeUI({ toolInvocation }: WebSearchGenerativeUIProps) {
  const bottomSheetRef = useSheetRef();
  const { colors } = useColorScheme();
  const { t } = useTranslation();

  const handleCardPress = () => {
    bottomSheetRef.current?.present();
  };

  const handleSourcePress = async (url: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      }
    } catch (error) {
      Sentry.captureException(error, {
        tags: { feature: 'ai.webSearch', action: 'openSource' },
        extra: { url },
      });
    }
  };

  const formatDomain = (url: string) => {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  };

  switch (toolInvocation.state) {
    case 'input-streaming':
      return <ToolCard text={t('ai.tools.initiatingWebSearch')} icon="loading" />;
    case 'input-available':
      return (
        <ToolCard
          text={t('ai.tools.searchingWebFor', { query: toolInvocation.input.query })}
          icon="loading"
        />
      );
    case 'output-available':
      return toolInvocation.output.success ? (
        <>
          <ToolCard
            text={t('ai.tools.searchedFor', { query: toolInvocation.input.query })}
            onPress={handleCardPress}
            icon={<Icon name="web" size={20} color={colors.primary} />}
          />
          <Sheet ref={bottomSheetRef} snapPoints={['85%']}>
            <BottomSheetScrollView style={{ flex: 1 }}>
              <Text variant="title3" className="px-6 pt-2 pb-1 font-medium">
                {t('ai.tools.searchedFor', { query: toolInvocation.input.query })}
              </Text>
              {toolInvocation.output.data.sources.length > 0 ? (
                <>
                  <SectionHeader
                    title={t('ai.tools.sources', {
                      count: toolInvocation.output.data.sources.length,
                    })}
                  />
                  {toolInvocation.output.data.sources.map((source, index) => (
                    <ListRow
                      key={source.id || String(index)}
                      icon="link-variant"
                      title={formatDomain(source.url)}
                      supporting={source.url}
                      onPress={() => void handleSourcePress(source.url)}
                      accessibilityRole="link"
                      trailing={<Icon name="open-in-new" size={24} color={colors.grey} />}
                    />
                  ))}
                </>
              ) : null}
              <View className="h-8" />
            </BottomSheetScrollView>
          </Sheet>
        </>
      ) : (
        <ToolCard text={t('ai.tools.couldntSearchWeb')} icon="error" />
      );

    case 'output-error':
      return <ToolCard text={t('ai.tools.couldntSearchWeb')} icon="error" />;
    default:
      return null;
  }
}

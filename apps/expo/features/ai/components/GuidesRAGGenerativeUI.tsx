import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { MetaRow, TonalChip } from 'expo-app/components/md3';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { getResponsiveCardWidth } from 'expo-app/lib/utils/responsiveLayout';
import { useRef, useState } from 'react';
import {
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from 'react-native';
import type { ToolInvocation } from '../types';
import { ToolCard } from './ToolCard';

interface GuideSearchResult {
  file_id: string;
  filename: string;
  score: number;
  attributes: {
    timestamp: number;
    folder: string;
    filename: string;
  };
  content: Array<{
    id: string;
    type: string;
    text: string;
  }>;
  url: string;
}

interface GuidesSearchResultsData {
  object: string;
  search_query: string;
  data: GuideSearchResult[];
  has_more: boolean;
  next_page: string | null;
}

interface GuidesRAGToolInput {
  query: string;
  limit?: number;
}

type GuidesRAGToolOutput =
  | {
      success: true;
      data: GuidesSearchResultsData;
    }
  | {
      success: false;
      error: string;
    };

export type GuidesRAGTool = {
  type: 'tool-searchPackratOutdoorGuidesRAG';
} & ToolInvocation<GuidesRAGToolInput, GuidesRAGToolOutput>;

interface GuidesRAGGenerativeUIProps {
  toolInvocation: GuidesRAGTool;
}

const CARD_SPACING = 16;

export function GuidesRAGGenerativeUI({ toolInvocation }: GuidesRAGGenerativeUIProps) {
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = getResponsiveCardWidth({ width: screenWidth });
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const [currentIndex, setCurrentIndex] = useState(0);

  const formatGuideTitle = (filename: string) => {
    return filename
      .replace('.mdx', '')
      .split('-')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  const truncateText = ({ text, maxLength = 120 }: { text: string; maxLength?: number }) => {
    if (text.length <= maxLength) return text;
    return `${text.substring(0, maxLength).trim()}...`;
  };

  const handleGuidePress = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch (error) {
      Sentry.captureException(error, {
        tags: { feature: 'ai.guidesRAG', action: 'openGuide' },
        extra: { url },
      });
    }
  };

  const getRelevanceText = (score: number) => {
    if (score >= 0.7) return t('ai.tools.highlyRelevant');
    if (score >= 0.5) return t('ai.tools.relevant');
    return t('ai.tools.somewhatRelevant');
  };

  const getRelevanceTone = (score: number) => (score >= 0.7 ? 'primary' : 'neutral');

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const contentOffset = event.nativeEvent.contentOffset.x;
    const index = Math.round(contentOffset / (cardWidth + CARD_SPACING));
    setCurrentIndex(index);
  };

  const scrollToIndex = (index: number) => {
    scrollViewRef.current?.scrollTo({
      x: index * (cardWidth + CARD_SPACING),
      animated: true,
    });
  };

  switch (toolInvocation.state) {
    case 'input-streaming':
      return <ToolCard text={t('ai.tools.initiatingGuideSearch')} icon="loading" />;
    case 'input-available':
      return (
        <ToolCard
          text={t('ai.tools.searchingGuidesFor', { query: toolInvocation.input.query })}
          icon="loading"
        />
      );
    case 'output-available':
      return toolInvocation.output.success ? (
        toolInvocation.output.data.data.length === 0 ? (
          <ToolCard text={t('ai.tools.noGuidesFound')} icon="info" />
        ) : (
          <View className="my-2">
            <View className="mb-2">
              <Text variant="subhead" className="font-medium text-primary">
                {t('ai.tools.guideSearchResults')}
              </Text>
              <Text variant="footnote" className="text-muted-foreground">
                {t('ai.tools.foundGuides', {
                  count: toolInvocation.output.data.data.length,
                  query: toolInvocation.input.query,
                })}
              </Text>
            </View>

            <ScrollView
              ref={scrollViewRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={cardWidth + CARD_SPACING}
              snapToAlignment="start"
              decelerationRate="fast"
              onScroll={handleScroll}
              scrollEventThrottle={16}
            >
              {toolInvocation.output.data.data.map((guide) => (
                <View
                  key={guide.file_id}
                  className="overflow-hidden rounded-xl"
                  style={{
                    width: cardWidth,
                    marginRight: CARD_SPACING,
                    backgroundColor: colors.card,
                    elevation: 1,
                  }}
                >
                  <Pressable
                    onPress={() => handleGuidePress(guide.url)}
                    android_ripple={{ color: colors.grey5 }}
                    accessibilityRole="link"
                    className="grow gap-2 p-4"
                  >
                    <View className="flex-row">
                      <TonalChip
                        icon="target"
                        label={getRelevanceText(guide.score)}
                        tone={getRelevanceTone(guide.score)}
                      />
                    </View>
                    <Text variant="body" className="font-medium" numberOfLines={2}>
                      {formatGuideTitle(guide.filename)}
                    </Text>
                    {guide.content[0] ? (
                      <Text variant="subhead" className="text-muted-foreground" numberOfLines={4}>
                        {truncateText({ text: guide.content[0].text.trim() })}
                      </Text>
                    ) : null}
                    <View className="mt-auto flex-row items-center justify-between pt-2">
                      <MetaRow
                        items={[{ icon: 'book-open-outline', label: t('ai.tools.packratGuides') }]}
                      />
                      <View className="flex-row items-center gap-1">
                        <Text variant="subhead" className="font-medium text-primary">
                          {t('ai.tools.readMore')}
                        </Text>
                        <Icon name="open-in-new" size={18} color={colors.primary} />
                      </View>
                    </View>
                  </Pressable>
                </View>
              ))}
            </ScrollView>

            {toolInvocation.output.data.data.length > 1 && (
              <View className="flex-row items-center justify-center gap-2 pt-3">
                {toolInvocation.output.data.data.map((item, index) => (
                  <Pressable
                    key={item.file_id}
                    onPress={() => scrollToIndex(index)}
                    accessibilityRole="button"
                    hitSlop={8}
                    className="h-2 rounded-full"
                    style={{
                      width: index === currentIndex ? 24 : 8,
                      backgroundColor: index === currentIndex ? colors.primary : colors.grey4,
                    }}
                  />
                ))}
              </View>
            )}
          </View>
        )
      ) : (
        <ToolCard text={t('ai.tools.errorFetchingGuides')} icon="error" />
      );
    default:
      return null;
  }
}

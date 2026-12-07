import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useState } from 'react';
import { View } from 'react-native';
import type { CatalogItem } from '../types';

const COLLAPSED_COUNT = 3;

/**
 * Questions & answers from owners, a few at first with the rest a tap away, followed by any
 * common questions the retailer answers. Renders nothing when there are neither.
 */
export function ItemQuestions({
  qas,
  faqs,
}: {
  qas: CatalogItem['qas'];
  faqs: CatalogItem['faqs'];
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const questions = qas ?? [];
  const common = faqs ?? [];
  if (questions.length === 0 && common.length === 0) return null;
  const shown = expanded ? questions : questions.slice(0, COLLAPSED_COUNT);

  return (
    <View className="mt-8 gap-4">
      {questions.length > 0 ? (
        <View className="gap-4">
          <Text variant="callout" accessibilityRole="header">
            {t('catalog.questionsAndAnswers')}
          </Text>
          {shown.map((qa) => {
            const top = qa.answers[0];
            return (
              <View key={`${qa.question}-${qa.date}`} className="gap-1">
                <Text variant="body" className="font-medium">
                  {qa.question}
                </Text>
                <Text variant="body" className={top ? undefined : 'text-muted-foreground'}>
                  {top ? top.a : t('catalog.noAnswerYet')}
                </Text>
                {qa.answers.length > 1 ? (
                  <Text variant="footnote" className="text-muted-foreground">
                    {t('catalog.answers', { count: qa.answers.length })}
                  </Text>
                ) : null}
              </View>
            );
          })}
          {questions.length > COLLAPSED_COUNT ? (
            <View className="items-start">
              <Button
                variant="text"
                onPress={() => setExpanded((value) => !value)}
                testID={testIds.catalog.qaShowAll}
              >
                <Text>
                  {expanded
                    ? t('catalog.showFewerQuestions')
                    : t('catalog.showAllQuestions', { count: questions.length })}
                </Text>
              </Button>
            </View>
          ) : null}
        </View>
      ) : null}
      {common.length > 0 ? (
        <View className="gap-4">
          <Text variant="callout" accessibilityRole="header">
            {t('catalog.faqs')}
          </Text>
          {common.map((faq) => (
            <View key={faq.question} className="gap-1">
              <Text variant="body" className="font-medium">
                {faq.question}
              </Text>
              <Text variant="body">{faq.answer}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

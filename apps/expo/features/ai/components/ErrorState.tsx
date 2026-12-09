import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { View } from 'react-native';

interface ErrorStateProps {
  error?: Error;
  onRetry: () => void;
  onClear?: () => void;
}

const CONTEXT_OVERFLOW_PATTERNS = ['Context is full', 'Context limit reached'];

export function isContextOverflow(error: Error): boolean {
  return CONTEXT_OVERFLOW_PATTERNS.some((pattern) => error.message.includes(pattern));
}

/**
 * A failed answer, shown in the conversation: Retry for a one-off failure, Clear chat when the
 * conversation has grown too long to continue.
 */
export function ErrorState({ error, onRetry, onClear }: ErrorStateProps) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();

  if (!error) return null;
  const tooLong = isContextOverflow(error);

  return (
    <View className="mx-4 mb-4 gap-3 rounded-xl border border-border p-4">
      <View className="flex-row items-start gap-3">
        <Icon
          name={tooLong ? 'message-alert-outline' : 'alert-circle-outline'}
          size={24}
          color={colors.destructive}
        />
        <View className="flex-1 gap-1">
          <Text variant="body" className="font-medium">
            {tooLong ? t('errors.contextOverflow.title') : t('ai.answerFailedTitle')}
          </Text>
          <Text variant="subhead" className="text-muted-foreground">
            {tooLong ? t('errors.contextOverflow.description') : t('ai.answerFailedBody')}
          </Text>
        </View>
      </View>
      <View className="flex-row justify-end">
        {tooLong ? (
          onClear ? (
            <Button
              variant="filled"
              label={t('errors.contextOverflow.clearChat')}
              onPress={onClear}
              testID={testIds.aiChat.clearChatBtn}
            />
          ) : null
        ) : (
          <Button
            variant="outlined"
            icon="refresh"
            label={t('common.retry')}
            onPress={onRetry}
            testID={testIds.aiChat.retryBtn}
          />
        )}
      </View>
    </View>
  );
}

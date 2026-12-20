import { keyIn } from '@packrat/guards';
import { Text } from '@packrat/ui/src/text';
import type { ToolUIPart, UIMessage } from 'ai';
import { Markdown } from 'expo-app/components/Markdown';
import { cn } from 'expo-app/lib/cn';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { formatAIResponse } from 'expo-app/utils/format-ai-response';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, View } from 'react-native';
import { ToolInvocationRenderer } from './ToolInvocationRenderer';

interface ChatBubbleProps {
  item: UIMessage;
  /** Opens the message's actions (Copy, and Report for answers). */
  onLongPress?: (message: UIMessage) => void;
  testID?: string;
}

/** The text of a message, for copying and reporting. */
export function messageText(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

/**
 * One message, in the pattern Gemini uses on Android: the hiker's words in a tonal bubble on the
 * right, answers as full-width text with any lookup results as cards. Long-press for actions; an
 * answer's press highlight spans the full screen width.
 */
export const ChatBubble = React.memo(function ChatBubble({
  item,
  onLongPress,
  testID,
}: ChatBubbleProps) {
  const isAI = item.role === 'assistant';
  const { colors } = useColorScheme();

  const handleLongPress = onLongPress
    ? () => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onLongPress(item);
      }
    : undefined;

  return (
    <View testID={testID} className={cn(isAI ? 'mb-2 items-stretch' : 'mb-4 items-end px-4 pl-16')}>
      <Pressable
        onLongPress={handleLongPress}
        delayLongPress={350}
        android_ripple={handleLongPress ? { color: colors.grey5 } : undefined}
        className={cn(isAI ? 'px-4 py-1' : 'rounded-[20px] px-4 py-2.5')}
        style={isAI ? undefined : { backgroundColor: colors.secondary }}
      >
        {item.parts.map((part, idx) => {
          const key = `${part.type}-${idx}`;
          if (part.type === 'text') {
            return isAI ? (
              <Markdown key={key}>{formatAIResponse(part.text)}</Markdown>
            ) : (
              <Text key={key} variant="body" style={{ color: colors.secondaryForeground }}>
                {part.text}
              </Text>
            );
          }

          if (isAI && part.type.startsWith('tool-')) {
            // safe-cast: startsWith('tool-') guard confirms this part is a ToolUIPart; ai's union
            // type is too wide for TypeScript to narrow statically on a string prefix check.
            const toolPart = part as ToolUIPart;
            const toolKey = keyIn(toolPart, 'toolCallId') ? toolPart.toolCallId : key;
            return (
              <View key={key} className="my-2">
                <ToolInvocationRenderer key={toolKey} toolInvocation={toolPart} />
              </View>
            );
          }

          return null;
        })}
      </Pressable>
    </View>
  );
});

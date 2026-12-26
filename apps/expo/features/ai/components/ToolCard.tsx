import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import type React from 'react';
import { Pressable, View } from 'react-native';

interface ToolCardProps {
  text: string;
  icon?: React.ReactElement | 'loading' | 'error' | 'info';
  onPress?: () => void;
}

/**
 * A lookup's status line while it runs, or a one-line result: an MD3 outlined card with a leading
 * indicator and, when it opens something, a trailing chevron.
 */
export function ToolCard({ text, icon, onPress }: ToolCardProps) {
  const { colors } = useColorScheme();

  const leading =
    icon === 'loading' ? (
      <ActivityIndicator size="small" color={colors.primary} />
    ) : icon === 'error' ? (
      <Icon name="alert-circle-outline" size={20} color={colors.destructive} />
    ) : icon === 'info' ? (
      <Icon name="information-outline" size={20} color={colors.primary} />
    ) : (
      icon
    );

  return (
    <View className="overflow-hidden rounded-xl border border-border">
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        android_ripple={onPress ? { color: colors.grey5 } : undefined}
        accessibilityRole={onPress ? 'button' : undefined}
        className="min-h-[48px] flex-row items-center gap-3 px-4 py-3"
      >
        {leading}
        <Text
          variant="subhead"
          className={icon === 'loading' ? 'flex-1 text-muted-foreground' : 'flex-1'}
          numberOfLines={2}
        >
          {text}
        </Text>
        {onPress ? <Icon name="chevron-right" size={24} color={colors.grey} /> : null}
      </Pressable>
    </View>
  );
}

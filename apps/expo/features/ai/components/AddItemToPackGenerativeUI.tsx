import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { ToolInvocation } from '../types';
import { ToolCard } from './ToolCard';

type AddItemToPackOutput =
  | {
      success: true;
      data: { packId: string; packName: string; item: { name: string; quantity?: number | null } };
    }
  | { success: false; error: string };

export type AddItemToPackTool = {
  type: 'tool-addItemToPack';
} & ToolInvocation<{ packId: string; name: string }, AddItemToPackOutput>;

/** What the assistant changed in a pack, with a way to open it. */
export function AddItemToPackGenerativeUI({
  toolInvocation,
}: {
  toolInvocation: AddItemToPackTool;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();

  switch (toolInvocation.state) {
    case 'input-streaming':
    case 'input-available':
      return <ToolCard text={t('ai.tools.addingItem')} icon="loading" />;
    case 'output-available': {
      const output = toolInvocation.output;
      if (!output.success) return <ToolCard text={t('ai.tools.itemNotAdded')} icon="error" />;
      const { packId, packName, item } = output.data;
      return (
        <View
          className="overflow-hidden rounded-xl"
          style={{ backgroundColor: colors.card, elevation: 1 }}
        >
          <Pressable
            onPress={() => router.push({ pathname: '/pack/[id]', params: { id: packId } })}
            android_ripple={{ color: colors.grey5 }}
            accessibilityRole="button"
            className="flex-row items-center gap-4 p-4"
          >
            <View
              className="h-10 w-10 items-center justify-center rounded-full"
              style={{ backgroundColor: colors.secondary }}
            >
              <Icon name="plus" size={20} color={colors.secondaryForeground} />
            </View>
            <View className="flex-1">
              <Text variant="body" className="font-medium">
                {t('ai.tools.itemAdded', { count: item.quantity ?? 1, item: item.name })}
              </Text>
              <Text variant="subhead" className="text-muted-foreground">
                {t('ai.tools.inPack', { pack: packName })}
              </Text>
            </View>
            <Icon name="chevron-right" size={24} color={colors.grey} />
          </Pressable>
        </View>
      );
    }
    case 'output-error':
      return <ToolCard text={t('ai.tools.itemNotAdded')} icon="error" />;
    default:
      return null;
  }
}

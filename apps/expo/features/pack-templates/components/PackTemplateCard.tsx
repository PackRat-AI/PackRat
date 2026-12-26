import { isArray } from '@packrat/guards';
import { Text } from '@packrat/ui/src/text';
import { appAlert } from 'expo-app/app/_layout';
import { ListCard, MetaRow, type OverflowAction, OverflowMenu } from 'expo-app/components/md3';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useDeletePackTemplate, usePackTemplateDetails } from '../hooks';
import { useWritePermissionCheck } from '../hooks/useWritePermissionCheck';
import type { PackTemplate } from '../types';
import { VerifiedSeal } from './OfficialTemplateRow';

type PackTemplateCard = {
  templateId: string;
  onPress: (template: PackTemplate) => void;
};

/** A template in a list, drawn like a pack card with the verified seal on official templates. */
export function PackTemplateCard({ templateId, onPress }: PackTemplateCard) {
  const template = usePackTemplateDetails(templateId);
  const deleteTemplate = useDeletePackTemplate();
  const canWrite = useWritePermissionCheck(templateId);
  const { t } = useTranslation();
  const formatGrams = useFormatGrams();

  const items = template.items && isArray(template.items) ? template.items : [];

  const actions: OverflowAction[] = canWrite
    ? [
        {
          key: 'edit',
          icon: 'pencil-outline',
          title: t('common.edit'),
          onPress: () =>
            router.push({ pathname: '/pack-templates/[id]/edit', params: { id: template.id } }),
        },
        {
          key: 'delete',
          icon: 'delete-outline',
          title: t('common.delete'),
          destructive: true,
          onPress: () =>
            appAlert.current?.alert({
              title: t('packTemplates.deletePackTemplate'),
              message: t('packTemplates.deletePackTemplateMessage'),
              buttons: [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('common.delete'),
                  style: 'destructive',
                  onPress: () => deleteTemplate(template.id),
                },
              ],
            }),
        },
      ]
    : [];

  const itemCount = items.length;

  return (
    <ListCard onPress={() => onPress(template)} testID={testIds.packTemplates.card(template.id)}>
      <View className="gap-1">
        <View className="flex-row items-start gap-2">
          <View className="flex-1 flex-row items-center gap-1">
            <Text variant="callout" className="shrink font-medium" numberOfLines={2}>
              {template.name}
            </Text>
            {template.isAppTemplate ? <VerifiedSeal size={18} /> : null}
          </View>
          <OverflowMenu
            actions={actions}
            accessibilityLabel={`${t('common.more')} ${template.name}`}
          />
        </View>
        <MetaRow
          items={[
            template.category ? { icon: 'tag-outline', label: template.category } : null,
            {
              icon: 'format-list-bulleted',
              label: `${itemCount} ${itemCount === 1 ? t('packTemplates.item') : t('packTemplates.items')}`,
            },
          ]}
        />
      </View>

      <View className="mt-4 flex-row gap-6">
        <View>
          <Text variant="caption1" className="text-muted-foreground">
            {t('packTemplates.base')}
          </Text>
          <Text variant="body" className="font-semibold">
            {formatGrams(template.baseWeight ?? 0)}
          </Text>
        </View>
        <View>
          <Text variant="caption1" className="text-muted-foreground">
            {t('packTemplates.total')}
          </Text>
          <Text variant="body" className="font-semibold">
            {formatGrams(template.totalWeight ?? 0)}
          </Text>
        </View>
      </View>
    </ListCard>
  );
}

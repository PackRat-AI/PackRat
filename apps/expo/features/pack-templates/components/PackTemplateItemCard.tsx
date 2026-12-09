import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { type OverflowAction, OverflowMenu } from 'expo-app/components/md3';
import { ItemListCard } from 'expo-app/features/packs/components/PackItemCard';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { useDeletePackTemplateItem } from '../hooks';
import type { PackTemplateItem } from '../types';
import { PackTemplateItemImage } from './PackTemplateItemImage';

type PackTemplateItemCardProps = {
  item: PackTemplateItem;
  belongsToAppTemplate: boolean;
  onPress: (item: PackTemplateItem) => void;
};

/** A template item, drawn with the same row as a pack item. */
export function PackTemplateItemCard({
  item,
  onPress,
  belongsToAppTemplate,
}: PackTemplateItemCardProps) {
  const router = useRouter();
  const deleteItem = useDeletePackTemplateItem();
  const { t } = useTranslation();
  const alertRef = useRef<AlertMethods>(null);

  const actions: OverflowAction[] = belongsToAppTemplate
    ? []
    : [
        {
          key: 'edit',
          icon: 'pencil-outline',
          title: t('common.edit'),
          onPress: () =>
            router.push({
              pathname: '/templateItem/[id]/edit',
              params: { id: item.id, packTemplateId: item.packTemplateId },
            }),
        },
        {
          key: 'delete',
          icon: 'delete-outline',
          title: t('common.delete'),
          destructive: true,
          onPress: () =>
            alertRef.current?.alert({
              title: t('packTemplates.deleteItem'),
              message: t('packTemplates.deleteItemMessage'),
              buttons: [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('common.delete'),
                  style: 'destructive',
                  onPress: () => deleteItem(item.id),
                },
              ],
            }),
        },
      ];

  return (
    <>
      <ItemListCard
        name={item.name}
        category={item.category}
        weight={item.weight}
        weightUnit={item.weightUnit}
        quantity={item.quantity}
        worn={item.worn}
        consumable={item.consumable}
        labels={{ worn: t('packTemplates.worn'), consumable: t('packTemplates.consumable') }}
        image={
          <PackTemplateItemImage item={item} className="h-14 w-14 rounded-xl" resizeMode="cover" />
        }
        onPress={() => onPress(item)}
        trailing={
          <OverflowMenu actions={actions} accessibilityLabel={`${t('common.more')} ${item.name}`} />
        }
      />
      <Alert title="" buttons={[]} ref={alertRef} />
    </>
  );
}

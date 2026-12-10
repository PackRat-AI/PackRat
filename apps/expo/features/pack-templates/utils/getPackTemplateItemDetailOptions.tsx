import { assertDefined } from '@packrat/guards';
import { appAlert } from 'expo-app/app/_layout';
import { type OverflowAction, OverflowMenu } from 'expo-app/components/md3';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { t } from 'expo-app/lib/i18n';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { useDeletePackTemplateItem, usePackTemplateItem } from '../hooks';
import { useWritePermissionCheck } from '../hooks/useWritePermissionCheck';

/** Template item app bar: Edit and Delete sit behind ⋮. */
export function getPackTemplateItemDetailOptions(id: string) {
  return {
    title: t('packTemplates.itemDetails'),
    headerRight: () => {
      const { t } = useTranslation();
      const router = useRouter();

      const item = usePackTemplateItem(id);
      assertDefined(item);
      const canWrite = useWritePermissionCheck(item.packTemplateId as string);

      const deleteItem = useDeletePackTemplateItem();

      if (!canWrite) return null;

      const actions: OverflowAction[] = [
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
            appAlert.current?.alert({
              title: t('packTemplates.deleteItem'),
              message: t('packTemplates.deleteItemMessage'),
              buttons: [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('common.delete'),
                  style: 'destructive',
                  onPress: () => {
                    deleteItem(item.id);
                    router.back();
                  },
                },
              ],
            }),
        },
      ];

      return (
        <View className="pr-2">
          <OverflowMenu actions={actions} accessibilityLabel={t('common.more')} />
        </View>
      );
    },
  };
}

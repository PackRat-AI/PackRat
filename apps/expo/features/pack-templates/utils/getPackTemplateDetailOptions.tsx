import { useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { appAlert } from 'expo-app/app/_layout';
import { Icon } from 'expo-app/components/Icon';
import { type OverflowAction, OverflowMenu } from 'expo-app/components/md3';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { t } from 'expo-app/lib/i18n';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import AddPackTemplateItemActions from '../components/AddPackTemplateItemActions';
import { useDeletePackTemplate } from '../hooks';
import { useWritePermissionCheck } from '../hooks/useWritePermissionCheck';

/** Template app bar, like a pack's: Edit one tap away, Add item and Delete behind ⋮. */
export function getPackTemplateDetailOptions(id: string) {
  return {
    title: t('packTemplates.packTemplateDetails'),
    headerRight: () => {
      const { colors } = useColorScheme();
      const { t } = useTranslation();
      const router = useRouter();
      const addPackTemplateItemActionsRef = useSheetRef();

      const deletePackTemplate = useDeletePackTemplate();

      const canWrite = useWritePermissionCheck(id as string);

      if (!canWrite) return null;

      const actions: OverflowAction[] = [
        {
          key: 'add-item',
          icon: 'plus',
          title: t('packTemplates.addItem'),
          onPress: () => addPackTemplateItemActionsRef.current?.present(),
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
                  onPress: () => {
                    deletePackTemplate(id);
                    if (router.canGoBack()) router.back();
                  },
                },
              ],
            }),
        },
      ];

      return (
        <View className="flex-row items-center gap-1 pr-2">
          <Button
            variant="plain"
            size="icon"
            accessibilityLabel={t('common.edit')}
            onPress={() => router.push({ pathname: '/pack-templates/[id]/edit', params: { id } })}
          >
            <Icon name="pencil-outline" color={colors.grey2} />
          </Button>
          <OverflowMenu actions={actions} accessibilityLabel={t('common.more')} />
          <AddPackTemplateItemActions ref={addPackTemplateItemActionsRef} packTemplateId={id} />
        </View>
      );
    },
  };
}

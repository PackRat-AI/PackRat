import { assertDefined } from '@packrat/guards';
import { appAlert } from 'expo-app/app/_layout';
import { type OverflowAction, OverflowMenu } from 'expo-app/components/md3';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { t } from 'expo-app/lib/i18n';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import {
  useDeletePackItem,
  usePackItemDetailsFromStore,
  usePackItemOwnershipCheck,
} from '../hooks';

/** Item app bar: every action sits behind ⋮ (Edit, Add to shopping list, Delete). */
export function getPackItemDetailOptions({ route }: { route: { params?: { id?: string } } }) {
  return {
    title: t('items.itemDetails'),
    headerRight: () => {
      const router = useRouter();
      const id = route.params?.id as string;

      const isOwner = usePackItemOwnershipCheck(id);
      const item = usePackItemDetailsFromStore(id);

      const deleteItem = useDeletePackItem();
      const shoppingListEnabled = useFeatureFlag('enableShoppingList');

      if (!isOwner) return null;
      assertDefined(item);

      const actions: OverflowAction[] = [
        {
          key: 'edit',
          icon: 'pencil-outline',
          title: t('common.edit'),
          onPress: () =>
            router.push({
              pathname: '/item/[id]/edit',
              params: { id: item.id, packId: item.packId },
            }),
        },
        ...(shoppingListEnabled
          ? [
              {
                key: 'shopping-list',
                icon: 'cart-plus' as const,
                title: t('catalog.addToShoppingList'),
                onPress: () =>
                  router.push({
                    pathname: '/shopping-list/form',
                    params: {
                      name: item.name,
                      packId: item.packId,
                      packItemId: item.id,
                      ...(item.catalogItemId != null
                        ? { catalogItemId: String(item.catalogItemId) }
                        : {}),
                    },
                  }),
              },
            ]
          : []),
        {
          key: 'delete',
          icon: 'delete-outline',
          title: t('common.delete'),
          destructive: true,
          onPress: () =>
            appAlert.current?.alert({
              title: t('packs.deleteItem'),
              message: t('packs.deleteItemConfirm'),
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
          <OverflowMenu
            actions={actions}
            accessibilityLabel={t('common.more')}
            testID={testIds.items.moreActionsBtn(item.id)}
          />
        </View>
      );
    },
  };
}

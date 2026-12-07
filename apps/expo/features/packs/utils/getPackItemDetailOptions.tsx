import { assertDefined } from '@packrat/guards';
import { Alert } from '@packrat/ui/src/alert';
import { Button } from '@packrat/ui/src/button';
import { Icon } from 'expo-app/components/Icon';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { t } from 'expo-app/lib/i18n';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import {
  useDeletePackItem,
  usePackItemDetailsFromStore,
  usePackItemOwnershipCheck,
} from '../hooks';

export function getPackItemDetailOptions({ route }: { route: { params?: { id?: string } } }) {
  return {
    title: t('items.itemDetails'),
    headerRight: () => {
      const { colors } = useColorScheme();
      const router = useRouter();
      const id = route.params?.id as string;

      const isOwner = usePackItemOwnershipCheck(id);
      const item = usePackItemDetailsFromStore(id);

      const deleteItem = useDeletePackItem();
      const shoppingListEnabled = useFeatureFlag('enableShoppingList');

      if (!isOwner) return null;
      assertDefined(item);

      return (
        <View className="flex-row items-center gap-[.4]">
          {shoppingListEnabled ? (
            <Button
              variant="plain"
              size="icon"
              accessibilityLabel={t('catalog.addToShoppingList')}
              onPress={() =>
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
                })
              }
            >
              <Icon name="cart-plus" color={colors.grey2} />
            </Button>
          ) : null}
          <Alert
            title={t('packs.deleteItem')}
            message={t('packs.deleteItemConfirm')}
            buttons={[
              {
                text: t('common.cancel'),
                style: 'cancel',
              },
              {
                text: t('common.ok'),
                onPress: () => {
                  deleteItem(item.id);
                  router.back();
                },
              },
            ]}
          >
            <Button variant="plain" size="icon">
              <Icon name="trash-can" color={colors.grey2} />
            </Button>
          </Alert>
          <Button
            variant="plain"
            size="icon"
            onPress={() =>
              router.push({
                pathname: '/item/[id]/edit',
                params: { id: item.id, packId: item.packId },
              })
            }
          >
            <Icon name="pencil-box-outline" color={colors.grey2} />
          </Button>
        </View>
      );
    },
  };
}

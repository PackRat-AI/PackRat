import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useShoppingList } from 'expo-app/features/shopping-list/hooks/useShoppingList';
import { toBuyCount } from 'expo-app/features/shopping-list/utils/shoppingList';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export function ShoppingListTile() {
  const { t } = useTranslation();
  const router = useRouter();
  const { data } = useShoppingList();
  const count = toBuyCount(data);
  return (
    <HomeRow
      title={t('packs.shoppingList')}
      subtitle={
        count > 0 ? t('shoppingList.toBuy', { count }) : t('home.rowSubtitles.shoppingList')
      }
      icon="cart-outline"
      iconClassName="bg-pink-500"
      onPress={() => router.push('/shopping-list')}
    />
  );
}

import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export function ShoppingListTile() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <HomeRow
      title={t('packs.shoppingList')}
      subtitle={t('home.rowSubtitles.shoppingList')}
      icon="cart-outline"
      iconClassName="bg-pink-500"
      onPress={() => router.push('/shopping-list')}
    />
  );
}

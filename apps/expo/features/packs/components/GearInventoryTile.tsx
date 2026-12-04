import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';
import { useUserPackItems } from '../hooks';

export function GearInventoryTile() {
  const { t } = useTranslation();
  const router = useRouter();
  const items = useUserPackItems();
  return (
    <HomeRow
      title={t('packs.gearInventory')}
      subtitle={t('home.itemCount', { count: items.length })}
      icon="package-variant-closed"
      iconClassName="bg-orange-500"
      onPress={() => router.push('/gear-inventory')}
    />
  );
}

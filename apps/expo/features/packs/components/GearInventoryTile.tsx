import { useGearItems } from 'expo-app/features/gear/hooks/useGear';
import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';

export function GearInventoryTile() {
  const { t } = useTranslation();
  const router = useRouter();
  const { data: gear } = useGearItems();
  const count = (gear ?? []).filter((item) => item.status !== 'retired').length;
  return (
    <HomeRow
      title={t('packs.gearInventory')}
      subtitle={t('home.itemCount', { count })}
      icon="package-variant-closed"
      iconClassName="bg-orange-500"
      onPress={() => router.push('/gear-inventory')}
    />
  );
}

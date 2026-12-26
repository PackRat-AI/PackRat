import { GearCatalogSearchScreen } from 'expo-app/features/gear';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { Redirect } from 'expo-router';

export default function GearInventoryRoute() {
  const enabled = useFeatureFlag('enableGearInventory');
  if (!enabled) return <Redirect href="/" />;
  return <GearCatalogSearchScreen />;
}

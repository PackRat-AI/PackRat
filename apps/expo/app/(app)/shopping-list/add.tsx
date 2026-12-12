import { ShoppingCatalogSearchScreen } from 'expo-app/features/shopping-list';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { Redirect } from 'expo-router';

export default function ShoppingListRoute() {
  const enabled = useFeatureFlag('enableShoppingList');
  if (!enabled) return <Redirect href="/" />;
  return <ShoppingCatalogSearchScreen />;
}

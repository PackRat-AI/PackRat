import { CatalogSearchPicker } from 'expo-app/features/catalog/components/CatalogSearchPicker';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useShoppingList } from '../hooks/useShoppingList';
import { findShoppingItemForCatalog } from '../utils/shoppingList';

/** Add starts with a catalog search so the details fill in; a typed name can be kept as is. */
export function ShoppingCatalogSearchScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { data } = useShoppingList();

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
      <Stack.Screen options={{ title: t('shoppingList.search.title') }} />
      <CatalogSearchPicker
        placeholder={t('shoppingList.search.placeholder')}
        noResults={t('shoppingList.search.noResults')}
        errorMessage={t('shoppingList.search.error')}
        manualLabel={(query) =>
          query
            ? t('shoppingList.search.keepName', { name: query })
            : t('shoppingList.search.addManually')
        }
        badgeFor={(item) =>
          findShoppingItemForCatalog({ items: data, catalogItemId: item.id })
            ? t('shoppingList.search.onList')
            : null
        }
        onPick={(item) => {
          const existing = findShoppingItemForCatalog({ items: data, catalogItemId: item.id });
          if (existing) {
            router.replace({ pathname: '/shopping-list/[id]', params: { id: existing.id } });
            return;
          }
          router.push({
            pathname: '/shopping-list/form',
            params: { catalogItemId: String(item.id) },
          });
        }}
        onManual={(query) =>
          router.push({ pathname: '/shopping-list/form', params: query ? { name: query } : {} })
        }
        searchTestID={testIds.shoppingList.searchInput}
        resultTestID={testIds.shoppingList.searchResult}
        manualTestID={testIds.shoppingList.searchKeepName}
      />
    </SafeAreaView>
  );
}

import { CatalogSearchPicker } from 'expo-app/features/catalog/components/CatalogSearchPicker';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useGearItems } from '../hooks/useGear';
import { findGearForCatalogItem } from '../utils/gearInventory';

/** Add starts with a catalog search; a result or "Add manually" opens the gear form. */
export function GearCatalogSearchScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { data: gear } = useGearItems();

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
      <Stack.Screen options={{ title: t('gear.search.title') }} />
      <CatalogSearchPicker
        placeholder={t('gear.search.placeholder')}
        noResults={t('gear.search.noResults')}
        errorMessage={t('gear.search.error')}
        manualLabel={(query) =>
          query ? t('gear.search.addManuallyNamed', { name: query }) : t('gear.search.addManually')
        }
        badgeFor={(item) =>
          findGearForCatalogItem({ items: gear, catalogItemId: item.id })
            ? t('gear.search.owned')
            : null
        }
        onPick={(item) =>
          router.push({
            pathname: '/gear-inventory/form',
            params: { catalogItemId: String(item.id) },
          })
        }
        onManual={(query) =>
          router.push({ pathname: '/gear-inventory/form', params: query ? { name: query } : {} })
        }
        searchTestID={testIds.gear.searchInput}
        resultTestID={testIds.gear.searchResult}
        manualTestID={testIds.gear.searchAddManually}
      />
    </SafeAreaView>
  );
}

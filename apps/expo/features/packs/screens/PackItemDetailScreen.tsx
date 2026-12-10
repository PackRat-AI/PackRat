import { isDefined } from '@packrat/guards';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import {
  getNotes,
  getQuantity,
  hasNotes,
  isConsumable,
  isWorn,
} from 'expo-app/lib/utils/itemCalculations';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ItemDetailLayout } from '../components/ItemDetailLayout';
import { PackItemImage } from '../components/PackItemImage';
import { SimilarItemsForPackItem } from '../components/SimilarItemsForPackItem';
import {
  usePackItemDetailsFromApi,
  usePackItemDetailsFromStore,
  usePackItemOwnershipCheck,
} from '../hooks';

export function ItemDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams();
  const isOwnedByUser = usePackItemOwnershipCheck(id as string);

  const itemFromStore = usePackItemDetailsFromStore(id as string); // Using user owned item from store to ensure component updates when user modifies it
  const {
    item: itemFromApi,
    isLoading,
    isError,
    error,
    refetch,
  } = usePackItemDetailsFromApi({
    id: id as string,
    enabled: !isOwnedByUser,
  }); // Fetch non user owned items from api

  const item = isOwnedByUser ? itemFromStore : itemFromApi;

  // Loading state for non-owned items
  if (!isOwnedByUser && isLoading) {
    return (
      <SafeAreaView edges={['bottom']} className="flex-1">
        <View className="flex-1 items-center justify-center p-4">
          <ActivityIndicator />
        </View>
      </SafeAreaView>
    );
  }

  // Error state for non-owned packs
  if (!isOwnedByUser && isError) {
    return (
      <SafeAreaView edges={['bottom']} className="flex-1">
        <View className="flex-1 items-center justify-center p-8">
          <View className="mb-4 rounded-full bg-destructive/10 p-4">
            <Icon name="exclamation" size={32} color="text-destructive" />
          </View>
          <Text className="mb-2 text-lg font-medium text-foreground">
            {t('packs.failedToLoadItemDetails')}
          </Text>
          <Text className="mb-6 text-center text-muted-foreground">
            {error?.message || t('packs.pleaseTryAgain')}
          </Text>
          <View className="flex-row justify-center gap-2">
            <Button variant="primary" onPress={() => refetch()}>
              <Text>{t('packs.tryAgain')}</Text>
            </Button>
            <Button variant="secondary" onPress={router.back}>
              <Text>{t('packs.goBack')}</Text>
            </Button>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!isDefined(item)) {
    return (
      <SafeAreaView edges={['bottom']} className="flex-1">
        <View className="flex-1 items-center justify-center p-4">
          <ActivityIndicator />
        </View>
      </SafeAreaView>
    );
  }

  const navigateToChat = () => {
    router.push({
      pathname: '/ai-chat',
      params: { itemId: item.id, itemName: item.name, contextType: 'item' },
    });
  };

  return (
    <ItemDetailLayout
      image={<PackItemImage item={item} className="h-64 w-full" resizeMode="contain" />}
      name={item.name}
      category={item.category}
      description={item.description}
      notes={hasNotes(item) ? getNotes(item) : null}
      weight={item.weight}
      weightUnit={item.weightUnit}
      quantity={getQuantity(item)}
      worn={isWorn(item)}
      consumable={isConsumable(item)}
      actions={
        isOwnedByUser ? (
          <Button variant="secondary" className="flex-1" onPress={navigateToChat}>
            <Icon name="creation-outline" size={18} />
            <Text>{t('packs.askAIAboutThis')}</Text>
          </Button>
        ) : null
      }
    >
      <SimilarItemsForPackItem
        packId={item.packId}
        itemId={item.id}
        itemName={item.name}
        limit={5}
        threshold={0.1}
      />
    </ItemDetailLayout>
  );
}

import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { CreatePackItemForm } from 'expo-app/features/packs/screens/CreatePackItemForm';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { NotFoundScreen } from 'expo-app/screens/NotFoundScreen';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { usePackItemDetailsFromApi, usePackItemDetailsFromStore } from '../hooks';

export function EditPackItemScreen() {
  const { t } = useTranslation();
  const { id, packId, remote } = useLocalSearchParams();
  const effectiveItemId = Array.isArray(id) ? id[0] : id;
  const effectivePackId = Array.isArray(packId) ? packId[0] : packId;
  // An item in a pack shared with me is not in my store, so it is read from the API.
  const isRemote = (Array.isArray(remote) ? remote[0] : remote) === '1';

  const itemFromStore = usePackItemDetailsFromStore(effectiveItemId || '');
  const { item: itemFromApi, isLoading } = usePackItemDetailsFromApi({
    id: effectiveItemId || '',
    enabled: isRemote,
  });
  const item = isRemote ? itemFromApi : itemFromStore;

  if (isRemote && isLoading) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  }

  if (!item || !effectivePackId || !effectiveItemId) {
    return (
      <NotFoundScreen
        title={t('packs.packNotFound')}
        message={t('packs.pleaseGetLocation')}
        backButtonLabel={t('packs.goBack')}
      />
    );
  }

  return <CreatePackItemForm packId={effectivePackId} existingItem={item} remote={isRemote} />;
}

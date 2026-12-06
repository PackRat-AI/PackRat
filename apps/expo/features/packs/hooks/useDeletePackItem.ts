import { packItemsStore, packsStore } from 'expo-app/features/packs/store';
import { obs } from 'expo-app/lib/store';
import { useCallback } from 'react';

export function useDeletePackItem() {
  const deletePackItem = useCallback((id: string) => {
    // Soft delete by setting deleted flag
    const item = obs({ store: packItemsStore, id: id });
    item.deleted.set(true);
    const packId = item.packId.peek();
    if (packId) obs({ store: packsStore, id: packId }).localUpdatedAt.set(new Date().toISOString());

    return Promise.resolve({ id });
  }, []);

  return deletePackItem;
}

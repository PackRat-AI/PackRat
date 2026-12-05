import { use$ } from '@legendapp/state/react';
import { getPackItems } from 'expo-app/features/packs/store';
import { obs } from 'expo-app/lib/store';
import { packingModeStore } from '../store/packingMode';
import { computePackingProgress, type PackingProgress } from '../utils/packingProgress';

/** How much of a pack is packed, kept live as items are ticked, added or removed. */
export function usePackingProgress(packId: string | undefined): PackingProgress | null {
  return use$(() => {
    if (!packId) return null;
    const itemIds = getPackItems(packId).map((item) => item.id);
    const packedState = obs({ store: packingModeStore, id: packId }).get();
    return computePackingProgress({ itemIds, packedState });
  });
}

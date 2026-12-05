import { use$ } from '@legendapp/state/react';

import { packsStore } from 'expo-app/features/packs/store';
import { packLastEditedTime } from '../utils/packLastEdited';

export function usePacks() {
  const packs = use$(() => {
    const packsArray = Object.values(packsStore.get());

    return packsArray
      .filter((pack) => pack.deleted === false)
      .sort((a, b) => packLastEditedTime(b) - packLastEditedTime(a));
  });

  return packs;
}

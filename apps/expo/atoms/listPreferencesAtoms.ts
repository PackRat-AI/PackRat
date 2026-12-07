import { GEAR_SORTS, type GearSort } from 'expo-app/features/gear/utils/gearInventory';
import {
  SHOPPING_SORTS,
  type ShoppingSort,
} from 'expo-app/features/shopping-list/utils/shoppingList';
import { atomWithAsyncStorage } from './atomWithAsyncStorage';

const oneOf =
  <T extends string>({ options, fallback }: { options: readonly T[]; fallback: T }) =>
  (raw: unknown): T =>
    options.find((option) => option === raw) ?? fallback;

/** How Gear Inventory is sorted, kept across launches. */
export const gearSortAtom = atomWithAsyncStorage<GearSort>({
  key: 'gearInventory.sort',
  initialValue: 'name',
  deserialize: oneOf({ options: GEAR_SORTS, fallback: 'name' }),
});

/** Whether Gear Inventory groups by category, kept across launches. */
export const gearGroupedAtom = atomWithAsyncStorage<boolean>({
  key: 'gearInventory.groupByCategory',
  initialValue: true,
  deserialize: (raw) => raw !== false,
});

/** How the Shopping List is sorted, kept across launches. */
export const shoppingSortAtom = atomWithAsyncStorage<ShoppingSort>({
  key: 'shoppingList.sort',
  initialValue: 'category',
  deserialize: oneOf({ options: SHOPPING_SORTS, fallback: 'category' }),
});

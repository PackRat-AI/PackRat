import { assertDefined } from '@packrat/guards';
import { ItemDetailLayout } from 'expo-app/features/packs/components/ItemDetailLayout';
import {
  getNotes,
  getQuantity,
  hasNotes,
  isConsumable,
  isWorn,
} from 'expo-app/lib/utils/itemCalculations';
import { useLocalSearchParams } from 'expo-router';
import { PackTemplateItemImage } from '../components/PackTemplateItemImage';
import { usePackTemplateItem } from '../hooks/usePackTemplateItem';

/** A template item's detail, drawn with the same layout as a pack item's. */
export function PackTemplateItemDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = usePackTemplateItem(id as string);
  assertDefined(item);

  return (
    <ItemDetailLayout
      image={<PackTemplateItemImage item={item} className="h-64 w-full" resizeMode="contain" />}
      name={item.name}
      category={item.category}
      description={item.description}
      notes={hasNotes(item) ? getNotes(item) : null}
      weight={item.weight}
      weightUnit={item.weightUnit}
      quantity={getQuantity(item)}
      worn={isWorn(item)}
      consumable={isConsumable(item)}
    />
  );
}

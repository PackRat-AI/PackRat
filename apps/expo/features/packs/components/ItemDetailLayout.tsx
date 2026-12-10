import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Text } from '@packrat/ui/src/text';
import { SectionHeader, StatGrid, TonalChip } from 'expo-app/components/md3';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { convertToGrams } from '../utils/convertToGrams';

/**
 * The detail screen shared by pack items and template items, laid out like a product page in
 * Google Play or the App Store: a large photo on a light stage, the name with its labels, the
 * key figures in one summary row, then description, notes, actions and related content.
 */
export function ItemDetailLayout({
  image,
  name,
  category,
  description,
  notes,
  weight,
  weightUnit,
  quantity,
  worn,
  consumable,
  actions,
  children,
}: {
  image: ReactNode;
  name: string;
  category?: string | null;
  description?: string | null;
  notes?: string | null;
  weight: number;
  weightUnit: string;
  quantity: number;
  worn: boolean;
  consumable: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const formatGrams = useFormatGrams();
  const appBarScroll = useTopAppBarScroll();
  const each = convertToGrams({ weight: Number(weight) || 0, unit: weightUnit });
  const qty = Math.max(1, quantity || 1);

  return (
    <SafeAreaView edges={['bottom']} className="flex-1">
      <ScrollView {...appBarScroll} contentContainerStyle={{ paddingBottom: 32 }}>
        {/* No fill on the clipping frame: on Android it shows as a thin arc at each corner. */}
        <View className="mx-4 mt-2 overflow-hidden rounded-3xl">{image}</View>

        <View className="gap-2 px-4 pt-4">
          <Text variant="title1" className="font-semibold">
            {name}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {category ? <TonalChip icon="tag-outline" label={category} /> : null}
            {worn ? (
              <TonalChip tone="primary" icon="tshirt-crew-outline" label={t('packs.filterWorn')} />
            ) : null}
            {consumable ? (
              <TonalChip icon="food-apple-outline" label={t('packs.filterConsumable')} />
            ) : null}
          </View>
        </View>

        <View className="pt-4">
          <StatGrid
            stats={[
              { key: 'each', label: t('packs.each'), value: formatGrams(each) },
              { key: 'qty', label: t('packs.quantity'), value: String(qty) },
              { key: 'total', label: t('packs.total'), value: formatGrams(each * qty) },
            ]}
          />
        </View>

        {actions ? <View className="flex-row gap-2 px-4 pt-4">{actions}</View> : null}

        {description ? (
          <>
            <SectionHeader title={t('packs.about')} />
            <Text wrap variant="body" className="px-4 text-muted-foreground">
              {description}
            </Text>
          </>
        ) : null}

        {notes ? (
          <>
            <SectionHeader title={t('packs.notesTitle')} />
            <Text wrap variant="body" className="px-4">
              {notes}
            </Text>
          </>
        ) : null}

        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

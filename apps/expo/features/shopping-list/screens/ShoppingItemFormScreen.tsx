import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { use$ } from '@legendapp/state/react';
import type { WeightUnit } from '@packrat/constants';
import { fromZod } from '@packrat/guards';
import { WeightUnitSchema } from '@packrat/schemas/constants';
import type { ShoppingListItem } from '@packrat/schemas/shoppingList';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { QuantityStepper } from 'expo-app/components/QuantityStepper';
import { SuggestionChips } from 'expo-app/components/SuggestionChips';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import { useCatalogItemDetails } from 'expo-app/features/catalog/hooks';
import { defaultCategory } from 'expo-app/features/catalog/utils/addToPack';
import { PackPickerSheet } from 'expo-app/features/packs/components/PackPickerSheet';
import { packsStore } from 'expo-app/features/packs/store';
import {
  FullScreenDialogHeader,
  OutlinedField,
  SectionLabel,
} from 'expo-app/features/trip-stats/components/DialogParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { queueSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import {
  newShoppingItemId,
  useShoppingList,
  useShoppingListMutations,
} from '../hooks/useShoppingList';

type Params = {
  id?: string;
  catalogItemId?: string;
  name?: string;
  packId?: string;
  packItemId?: string;
};

interface Draft {
  name: string;
  brand: string;
  category: string;
  quantity: number;
  estimatedPrice: string;
  notes: string;
  packId: string | null;
  packItemId: string | null;
  image: string | null;
  weight: number | null;
  weightUnit: WeightUnit | null;
  catalogItemId: number | null;
}

const emptyDraft = (params: Params): Draft => ({
  name: params.name ?? '',
  brand: '',
  category: '',
  quantity: 1,
  estimatedPrice: '',
  notes: '',
  packId: params.packId ?? null,
  packItemId: params.packItemId ?? null,
  image: null,
  weight: null,
  weightUnit: null,
  catalogItemId: null,
});

const draftFromItem = (item: ShoppingListItem): Draft => ({
  name: item.name,
  brand: item.brand ?? '',
  category: item.category ?? '',
  quantity: item.quantity,
  estimatedPrice: item.estimatedPrice != null ? String(item.estimatedPrice) : '',
  notes: item.notes ?? '',
  packId: item.packId,
  packItemId: item.packItemId,
  image: item.image,
  weight: item.weight,
  weightUnit: item.weightUnit,
  catalogItemId: item.catalogItemId,
});

const parsePrice = (value: string): number | null => {
  const n = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Full-screen dialog to add or edit a shopping-list item, filled in from the catalog if picked. */
export function ShoppingItemFormScreen() {
  const params = useLocalSearchParams<Params>();
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const { data } = useShoppingList();
  const mutations = useShoppingListMutations();
  const { data: catalogItem, isLoading: catalogLoading } = useCatalogItemDetails(
    params.catalogItemId ?? '',
  );
  const editing = data?.find((item) => item.id === params.id);
  const isEdit = !!params.id;

  const [draft, setDraft] = useState<Draft>(() => emptyDraft(params));
  const [initialised, setInitialised] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const packSheetRef = useRef<BottomSheetModal>(null);
  const packName = use$(() => (draft.packId ? packsStore[draft.packId]?.name.get() : undefined));

  useEffect(() => {
    if (initialised) return;
    if (editing) {
      setDraft(draftFromItem(editing));
      setInitialised(true);
    } else if (catalogItem) {
      setDraft((current) => ({
        ...current,
        name: catalogItem.name,
        brand: catalogItem.brand ?? '',
        category: defaultCategory(catalogItem.categories),
        estimatedPrice: catalogItem.price != null ? String(catalogItem.price) : '',
        image: catalogItem.images?.[0] ?? null,
        weight: catalogItem.weight,
        weightUnit: fromZod(WeightUnitSchema)(catalogItem.weightUnit) ?? null,
        catalogItemId: catalogItem.id,
      }));
      setInitialised(true);
    }
  }, [initialised, editing, catalogItem]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of data ?? []) if (item.category?.trim()) set.add(item.category.trim());
    return [...set].sort((a, b) => a.localeCompare(b)).slice(0, 10);
  }, [data]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const canSave = !saving && !!draft.name.trim();

  const finish = () => {
    if (!isEdit && router.canDismiss()) router.dismissTo('/shopping-list');
    else router.back();
  };

  const save = async () => {
    if (!draft.name.trim()) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    const fields = {
      name: draft.name.trim(),
      brand: draft.brand.trim() || null,
      category: draft.category.trim() || null,
      quantity: draft.quantity,
      estimatedPrice: parsePrice(draft.estimatedPrice),
      notes: draft.notes.trim() || null,
      packId: draft.packId,
      packItemId: draft.packItemId,
      image: draft.image,
      weight: draft.weight,
      weightUnit: draft.weightUnit,
      catalogItemId: draft.catalogItemId,
    };
    try {
      if (isEdit && params.id) {
        await mutations.update({ id: params.id, body: fields });
      } else {
        await mutations.create({ id: newShoppingItemId(), ...fields });
        queueSnackbar({
          scope: 'shoppingList',
          message: t('shoppingList.addedToList', { name: fields.name }),
        });
      }
      finish();
    } catch (err) {
      Sentry.captureException(err, { tags: { feature: 'shoppingList', action: 'save' } });
      setError(t('shoppingList.form.saveFailed'));
      setSaving(false);
    }
  };

  const loading = !initialised && (catalogLoading || (isEdit && !data));

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ headerShown: false }} />
      <FullScreenDialogHeader
        title={isEdit ? t('shoppingList.form.editTitle') : t('shoppingList.form.addTitle')}
        onClose={() => router.back()}
        onSave={() => void save()}
        canSave={canSave}
        saveLabel={t('shoppingList.form.save')}
        saveTestID={testIds.shoppingList.formSave}
        closeTestID={testIds.shoppingList.formClose}
      />
      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : (
        <KeyboardAvoidingView className="flex-1" behavior="height">
          <ScrollView
            contentContainerClassName="pb-16"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          >
            {error ? (
              <Text variant="subhead" className="px-4 pt-3 text-destructive">
                {error}
              </Text>
            ) : null}
            {draft.image ? (
              <View className="items-center pt-4">
                <CatalogItemImage imageUrl={draft.image} className="h-32 w-32 rounded-xl" />
              </View>
            ) : null}
            <SectionLabel>{t('gear.detail.details')}</SectionLabel>
            <OutlinedField
              label={t('shoppingList.form.name')}
              value={draft.name}
              onChangeText={(value) => set('name', value)}
              autoCapitalize="words"
              testID={testIds.shoppingList.formName}
            />
            {showErrors && !draft.name.trim() ? (
              <Text variant="footnote" className="px-8 text-destructive">
                {t('shoppingList.form.nameRequired')}
              </Text>
            ) : null}
            <OutlinedField
              label={t('shoppingList.form.brand')}
              value={draft.brand}
              onChangeText={(value) => set('brand', value)}
              autoCapitalize="words"
              testID={testIds.shoppingList.formBrand}
            />
            <OutlinedField
              label={t('shoppingList.form.category')}
              value={draft.category}
              onChangeText={(value) => set('category', value)}
              autoCapitalize="words"
              testID={testIds.shoppingList.formCategory}
            />
            <SuggestionChips
              suggestions={categories}
              value={draft.category}
              onPick={(value) => set('category', value)}
              testIDFor={(value) => `${testIds.shoppingList.formCategory}-${value}`}
            />
            <QuantityStepper
              label={t('shoppingList.form.quantity')}
              value={draft.quantity}
              onChange={(value) => set('quantity', value)}
              decreaseLabel={t('gear.form.decrease')}
              increaseLabel={t('gear.form.increase')}
              testID={testIds.shoppingList.formQuantity}
            />
            <OutlinedField
              label={t('shoppingList.form.estimatedPrice')}
              value={draft.estimatedPrice}
              onChangeText={(value) => set('estimatedPrice', value.replace(/[^0-9.,]/g, ''))}
              keyboardType="decimal-pad"
              testID={testIds.shoppingList.formPrice}
            />

            <SectionLabel>{t('shoppingList.form.forPack')}</SectionLabel>
            <Pressable
              onPress={() => packSheetRef.current?.present()}
              accessibilityRole="button"
              android_ripple={{ color: colors.grey5 }}
              className="min-h-14 flex-row items-center gap-4 px-4"
              testID={testIds.shoppingList.formPack}
            >
              <Icon name="bag-personal-outline" size={24} color={colors.grey} />
              <Text variant="body" className="flex-1" numberOfLines={1}>
                {packName ?? t('shoppingList.form.noPack')}
              </Text>
              {draft.packId ? (
                <Pressable
                  onPress={() => {
                    set('packId', null);
                    set('packItemId', null);
                  }}
                  hitSlop={8}
                  className="p-2"
                  accessibilityRole="button"
                  accessibilityLabel={t('shoppingList.form.noPack')}
                >
                  <Icon name="close" size={20} color={colors.grey} />
                </Pressable>
              ) : (
                <Icon name="menu-down" size={24} color={colors.grey} />
              )}
            </Pressable>

            <SectionLabel>{t('shoppingList.form.notes')}</SectionLabel>
            <OutlinedField
              label={t('shoppingList.form.notes')}
              value={draft.notes}
              onChangeText={(value) => set('notes', value)}
              multiline
              testID={testIds.shoppingList.formNotes}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
      <PackPickerSheet
        ref={packSheetRef}
        title={t('shoppingList.form.choosePack')}
        onSelect={(pack) => {
          packSheetRef.current?.dismiss();
          setDraft((current) => ({ ...current, packId: pack.id, packItemId: null }));
        }}
      />
    </View>
  );
}

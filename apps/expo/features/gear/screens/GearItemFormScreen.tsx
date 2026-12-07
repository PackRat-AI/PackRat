import type { WeightUnit } from '@packrat/constants';
import { WEIGHT_UNITS } from '@packrat/constants';
import { fromZod } from '@packrat/guards';
import { WeightUnitSchema } from '@packrat/schemas/constants';
import type { GearItem } from '@packrat/schemas/gear';
import { Button } from '@packrat/ui/src/button';
import { Card } from '@packrat/ui/src/card';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { startOfDay } from 'date-fns';
import { Icon } from 'expo-app/components/Icon';
import { QuantityStepper } from 'expo-app/components/QuantityStepper';
import { SuggestionChips } from 'expo-app/components/SuggestionChips';
import { useCatalogItemDetails } from 'expo-app/features/catalog/hooks';
import { decimalInput, defaultCategory } from 'expo-app/features/catalog/utils/addToPack';
import { useImagePicker } from 'expo-app/features/packs/hooks/useImagePicker';
import { uploadImage } from 'expo-app/features/packs/utils/uploadImage';
import {
  DateField,
  FullScreenDialogHeader,
  OutlinedField,
  SectionLabel,
} from 'expo-app/features/trip-stats/components/DialogParts';
import { SegmentedButtons } from 'expo-app/features/trip-stats/components/StatsParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { queueSnackbar } from 'expo-app/lib/pendingSnackbar';
import { handlePermissionDenied } from 'expo-app/lib/permissions/permissionDeniedAlert';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { GearImage } from '../components/GearImage';
import { newGearId, useGearItems, useGearMutations } from '../hooks/useGear';
import { findGearForCatalogItem, gearCategories } from '../utils/gearInventory';

type Params = { id?: string; duplicateOf?: string; catalogItemId?: string; name?: string };

interface Draft {
  name: string;
  brand: string;
  category: string;
  weight: string;
  weightUnit: WeightUnit;
  quantity: number;
  purchasePrice: string;
  purchaseDate: Date | null;
  notes: string;
  /** Stored image: a remote URL or an uploaded object's file name. */
  image: string | null;
  catalogItemId: number | null;
}

const emptyDraft = (name = ''): Draft => ({
  name,
  brand: '',
  category: '',
  weight: '',
  weightUnit: 'g',
  quantity: 1,
  purchasePrice: '',
  purchaseDate: null,
  notes: '',
  image: null,
  catalogItemId: null,
});

const draftFromGear = ({
  item,
  nameOverride,
}: {
  item: GearItem;
  nameOverride?: string;
}): Draft => ({
  name: nameOverride ?? item.name,
  brand: item.brand ?? '',
  category: item.category ?? '',
  weight: String(item.weight),
  weightUnit: item.weightUnit,
  quantity: item.quantity,
  purchasePrice: item.purchasePrice != null ? String(item.purchasePrice) : '',
  purchaseDate: item.purchaseDate ? new Date(item.purchaseDate) : null,
  notes: item.notes ?? '',
  image: item.image,
  catalogItemId: item.catalogItemId,
});

const parseNumber = (value: string): number | null => {
  const n = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * Material 3 full-screen dialog to add or edit owned gear. Opened from a catalog result it starts
 * filled in from the catalog, and offers to raise the quantity of gear the user already owns.
 */
export function GearItemFormScreen() {
  const params = useLocalSearchParams<Params>();
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const { data: gear } = useGearItems();
  const mutations = useGearMutations();
  const { pickImage, takePhoto } = useImagePicker();
  const catalogId = params.catalogItemId ? Number(params.catalogItemId) : undefined;
  const { data: catalogItem, isLoading: catalogLoading } = useCatalogItemDetails(
    params.catalogItemId ?? '',
  );

  const editing = gear?.find((item) => item.id === params.id);
  const duplicateSource = gear?.find((item) => item.id === params.duplicateOf);
  const isEdit = !!params.id;

  const [draft, setDraft] = useState<Draft>(() => emptyDraft(params.name ?? ''));
  const [localPhoto, setLocalPhoto] = useState<{ uri: string; fileName: string } | null>(null);
  const [initialised, setInitialised] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addSeparately, setAddSeparately] = useState(false);

  // Fill the form once its source has loaded.
  useEffect(() => {
    if (initialised) return;
    if (editing) {
      setDraft(draftFromGear({ item: editing }));
      setInitialised(true);
    } else if (duplicateSource) {
      setDraft(
        draftFromGear({
          item: duplicateSource,
          nameOverride: t('gear.form.copyName', { name: duplicateSource.name }),
        }),
      );
      setInitialised(true);
    } else if (catalogItem) {
      setDraft({
        ...emptyDraft(),
        name: catalogItem.name,
        brand: catalogItem.brand ?? '',
        category: defaultCategory(catalogItem.categories),
        weight: catalogItem.weight != null ? String(catalogItem.weight) : '',
        weightUnit: fromZod(WeightUnitSchema)(catalogItem.weightUnit) ?? 'g',
        image: catalogItem.images?.[0] ?? null,
        catalogItemId: catalogItem.id,
      });
      setInitialised(true);
    }
  }, [initialised, editing, duplicateSource, catalogItem, t]);

  const owned =
    !isEdit && !addSeparately
      ? findGearForCatalogItem({ items: gear, catalogItemId: catalogId })
      : undefined;
  const categories = useMemo(() => gearCategories(gear ?? []), [gear]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const nameError = showErrors && !draft.name.trim() ? t('gear.form.nameRequired') : null;
  const categoryError =
    showErrors && !draft.category.trim() ? t('gear.form.categoryRequired') : null;
  const canSave = !saving && !!draft.name.trim() && !!draft.category.trim();

  const close = () => router.back();

  /** Back to the inventory list, past the catalog search, after an add. */
  const finishAdd = () => {
    if (router.canDismiss()) router.dismissTo('/gear-inventory');
    else router.back();
  };

  const choosePhoto = async (source: 'camera' | 'library') => {
    try {
      const picked = source === 'camera' ? await takePhoto() : await pickImage();
      if (picked) setLocalPhoto({ uri: picked.uri, fileName: picked.fileName });
    } catch (err) {
      if (handlePermissionDenied(err)) return;
      setError(t('gear.form.photoFailed'));
    }
  };

  const increaseOwned = () => {
    if (!owned) return;
    const quantity = owned.quantity + draft.quantity;
    mutations.update({ id: owned.id, body: { quantity } }).catch((err) => {
      Sentry.captureException(err, { tags: { feature: 'gearInventory', action: 'increaseOwned' } });
    });
    queueSnackbar({
      scope: 'gear',
      message: t('gear.form.quantityIncreased', { count: quantity, name: owned.name }),
    });
    finishAdd();
  };

  const save = async () => {
    if (!draft.name.trim() || !draft.category.trim()) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let image = localPhoto ? null : draft.image;
      if (localPhoto) {
        Sentry.addBreadcrumb({
          category: 'gearInventory',
          message: 'Upload gear photo',
          level: 'info',
        });
        await uploadImage({ fileName: localPhoto.fileName, uri: localPhoto.uri });
        image = localPhoto.fileName;
      }
      const fields = {
        name: draft.name.trim(),
        brand: draft.brand.trim() || null,
        category: draft.category.trim(),
        weight: parseNumber(draft.weight) ?? 0,
        weightUnit: draft.weightUnit,
        quantity: draft.quantity,
        purchasePrice: parseNumber(draft.purchasePrice),
        purchaseDate: draft.purchaseDate ? draft.purchaseDate.toISOString() : null,
        notes: draft.notes.trim() || null,
        image,
        catalogItemId: draft.catalogItemId,
      };
      // The cache takes the change at once, so the dialog closes without waiting on the network.
      const newId = isEdit ? null : newGearId();
      const saved =
        isEdit && params.id
          ? mutations.update({ id: params.id, body: fields })
          : mutations.create({ id: newId ?? newGearId(), ...fields });
      saved.catch((err) => {
        Sentry.captureException(err, { tags: { feature: 'gearInventory', action: 'save' } });
      });
      if (isEdit) {
        router.back();
        return;
      }
      if (newId) {
        queueSnackbar({
          scope: 'gear',
          message: t('gear.form.added', { name: fields.name }),
          actionLabel: t('gear.undo'),
          onAction: () => mutations.remove([newId]),
          failureMessage: t('gear.actionFailed'),
        });
      }
      finishAdd();
    } catch (err) {
      Sentry.captureException(err, { tags: { feature: 'gearInventory', action: 'save' } });
      setError(t('gear.form.saveFailed'));
      setSaving(false);
    }
  };

  const photoUri = localPhoto?.uri ?? draft.image;
  const loadingSource = !initialised && (catalogLoading || (isEdit && !gear));

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ headerShown: false }} />
      <FullScreenDialogHeader
        title={isEdit ? t('gear.form.editTitle') : t('gear.form.addTitle')}
        onClose={close}
        onSave={() => void save()}
        canSave={canSave}
        saveLabel={t('gear.form.save')}
        saveTestID={testIds.gear.formSave}
        closeTestID={testIds.gear.formClose}
      />
      {loadingSource ? (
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
            {owned ? (
              <Card className="mx-4 mt-2 gap-2 p-4">
                <View className="flex-row items-center gap-3">
                  <Icon name="information-outline" size={24} color={colors.primary} />
                  <Text variant="heading" className="flex-1 font-medium">
                    {t('gear.form.alreadyOwnedTitle')}
                  </Text>
                </View>
                <Text variant="body" className="text-muted-foreground">
                  {t('gear.form.alreadyOwnedBody', { count: owned.quantity })}
                </Text>
                <View className="flex-row flex-wrap justify-end gap-2 pt-1">
                  <Button
                    variant="text"
                    onPress={() => setAddSeparately(true)}
                    testID={testIds.gear.formAddSeparately}
                  >
                    <Text>{t('gear.form.addSeparately')}</Text>
                  </Button>
                  <Button
                    variant="filled"
                    onPress={increaseOwned}
                    disabled={saving}
                    testID={testIds.gear.formIncreaseQuantity}
                  >
                    <Text>{t('gear.form.increaseQuantity')}</Text>
                  </Button>
                </View>
              </Card>
            ) : null}

            {error ? (
              <Text
                variant="subhead"
                className="px-4 pt-3 text-destructive"
                accessibilityLiveRegion="polite"
              >
                {error}
              </Text>
            ) : null}

            <View className="items-center gap-3 px-4 pt-4">
              {photoUri ? (
                <GearImage
                  image={photoUri}
                  userId={editing?.userId ?? duplicateSource?.userId ?? ''}
                  className="h-40 w-40 rounded-xl"
                />
              ) : (
                <View
                  className="h-40 w-40 items-center justify-center rounded-xl border border-border bg-card"
                  testID={testIds.gear.formPhoto}
                >
                  <Icon name="camera-outline" size={40} color={colors.grey} />
                </View>
              )}
              <View className="flex-row flex-wrap justify-center gap-2">
                <Button
                  variant="outlined"
                  icon="camera-outline"
                  onPress={() => void choosePhoto('camera')}
                >
                  <Text>{t('gear.form.takePhoto')}</Text>
                </Button>
                <Button
                  variant="outlined"
                  icon="image-outline"
                  onPress={() => void choosePhoto('library')}
                >
                  <Text>{t('gear.form.choosePhoto')}</Text>
                </Button>
                {photoUri ? (
                  <Button
                    variant="text"
                    onPress={() => {
                      setLocalPhoto(null);
                      set('image', null);
                    }}
                  >
                    <Text>{t('gear.form.removePhoto')}</Text>
                  </Button>
                ) : null}
              </View>
            </View>

            <SectionLabel>{t('gear.detail.details')}</SectionLabel>
            <OutlinedField
              label={t('gear.form.name')}
              value={draft.name}
              onChangeText={(value) => set('name', value)}
              autoCapitalize="words"
              testID={testIds.gear.formName}
            />
            {nameError ? <FieldError message={nameError} /> : null}
            <OutlinedField
              label={t('gear.form.brand')}
              value={draft.brand}
              onChangeText={(value) => set('brand', value)}
              autoCapitalize="words"
              testID={testIds.gear.formBrand}
            />
            <OutlinedField
              label={t('gear.form.category')}
              value={draft.category}
              onChangeText={(value) => set('category', value)}
              autoCapitalize="words"
              testID={testIds.gear.formCategory}
            />
            {categoryError ? <FieldError message={categoryError} /> : null}
            <SuggestionChips
              suggestions={categories.slice(0, 10)}
              value={draft.category}
              onPick={(value) => set('category', value)}
              testIDFor={testIds.gear.categoryChip}
            />

            <SectionLabel>{t('gear.form.weight')}</SectionLabel>
            <OutlinedField
              label={t('gear.form.weight')}
              value={draft.weight}
              onChangeText={(value) => set('weight', decimalInput(value))}
              keyboardType="decimal-pad"
              testID={testIds.gear.formWeight}
            />
            <View className="px-4 py-2">
              <SegmentedButtons
                options={WEIGHT_UNITS}
                value={draft.weightUnit}
                onChange={(unit) => set('weightUnit', unit)}
                label={(unit) => unit}
                testIDFor={testIds.gear.formUnit}
              />
            </View>
            <QuantityStepper
              label={t('gear.form.quantity')}
              value={draft.quantity}
              onChange={(value) => set('quantity', value)}
              decreaseLabel={t('gear.form.decrease')}
              increaseLabel={t('gear.form.increase')}
              testID={testIds.gear.formQuantity}
            />

            <SectionLabel>{t('gear.form.purchasePrice')}</SectionLabel>
            <OutlinedField
              label={t('gear.form.purchasePrice')}
              value={draft.purchasePrice}
              onChangeText={(value) => set('purchasePrice', decimalInput(value))}
              keyboardType="decimal-pad"
              testID={testIds.gear.formPrice}
            />
            {draft.purchaseDate ? (
              <View className="flex-row items-center">
                <View className="flex-1">
                  <DateField
                    label={t('gear.form.purchaseDate')}
                    value={draft.purchaseDate}
                    maximumDate={new Date()}
                    onChange={(date) => set('purchaseDate', date)}
                    testID={testIds.gear.formPurchaseDate}
                  />
                </View>
                <Button variant="text" onPress={() => set('purchaseDate', null)}>
                  <Text>{t('gear.form.clearPurchaseDate')}</Text>
                </Button>
              </View>
            ) : (
              <Pressable
                onPress={() => set('purchaseDate', startOfDay(new Date()))}
                accessibilityRole="button"
                android_ripple={{ color: colors.grey5 }}
                className="min-h-14 flex-row items-center gap-4 px-4"
                testID={testIds.gear.formPurchaseDate}
              >
                <Icon name="calendar-plus" size={24} color={colors.grey} />
                <Text variant="body">{t('gear.form.setPurchaseDate')}</Text>
              </Pressable>
            )}

            <SectionLabel>{t('gear.form.notes')}</SectionLabel>
            <OutlinedField
              label={t('gear.form.notes')}
              value={draft.notes}
              onChangeText={(value) => set('notes', value)}
              multiline
              testID={testIds.gear.formNotes}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

function FieldError({ message }: { message: string }) {
  return (
    <Text variant="footnote" className="px-8 text-destructive" accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

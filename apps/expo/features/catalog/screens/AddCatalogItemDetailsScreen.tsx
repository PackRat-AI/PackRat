import { use$ } from '@legendapp/state/react';
import { Button } from '@packrat/ui/src/button';
import { Card } from '@packrat/ui/src/card';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { Toggle } from '@packrat/ui/src/toggle';
import { normalize } from '@packrat/units';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { QuantityStepper } from 'expo-app/components/QuantityStepper';
import { SuggestionChips } from 'expo-app/components/SuggestionChips';
import { useGearItems } from 'expo-app/features/gear/hooks/useGear';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { findGearForCatalogItem } from 'expo-app/features/gear/utils/gearInventory';
import { packItemsStore, packsStore } from 'expo-app/features/packs/store';
import {
  FullScreenDialogHeader,
  OutlinedField,
  SectionLabel,
} from 'expo-app/features/trip-stats/components/DialogParts';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { queueSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { ErrorScreen } from 'expo-app/screens/ErrorScreen';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CatalogItemImage } from '../components/CatalogItemImage';
import { useCatalogItemDetails } from '../hooks';
import { useAddCatalogItemToPack } from '../hooks/useAddCatalogItemToPack';
import { categorySuggestions, defaultCategory, findDuplicatePackItem } from '../utils/addToPack';

/**
 * The details step of adding a catalog product to a pack, as a Material 3 full-screen dialog with
 * Add in the top bar: quantity, category, worn, consumable, notes, and whether it goes into Gear
 * Inventory too. A product the pack already holds offers Add Another instead of a second entry.
 */
export function AddCatalogItemDetailsScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const insets = useSafeAreaInsets();
  const formatGrams = useFormatGrams();
  const params = useLocalSearchParams<{ catalogItemId: string; packId: string }>();
  const catalogItemId = params.catalogItemId ?? '';
  const packId = params.packId ?? '';
  const { data: catalogItem, isLoading, isError, refetch } = useCatalogItemDetails(catalogItemId);
  const gearEnabled = useFeatureFlag('enableGearInventory');
  const { data: gear } = useGearItems();
  const addToPack = useAddCatalogItemToPack();

  const packName = use$(() => packsStore[packId]?.name.get());
  const packItems = use$(() => Object.values(packItemsStore.get()));

  const [quantity, setQuantity] = useState(1);
  const [category, setCategory] = useState('');
  const [worn, setWorn] = useState(false);
  const [consumable, setConsumable] = useState(false);
  const [notes, setNotes] = useState('');
  const [addToGear, setAddToGear] = useState(true);
  const [separate, setSeparate] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (catalogItem) setCategory(defaultCategory(catalogItem.categories));
  }, [catalogItem]);

  const duplicate = useMemo(
    () => findDuplicatePackItem(packItems, { packId, catalogItemId: catalogItem?.id }),
    [packItems, packId, catalogItem?.id],
  );
  const suggestions = useMemo(
    () => categorySuggestions({ catalogCategories: catalogItem?.categories, packItems, packId }),
    [catalogItem?.categories, packItems, packId],
  );
  const owned = gearEnabled ? findGearForCatalogItem(gear, catalogItem?.id) : undefined;

  const submit = async (bump: boolean) => {
    if (!catalogItem || adding) return;
    setAdding(true);
    try {
      const undo = await addToPack({
        catalogItem,
        packId,
        quantity,
        category,
        worn,
        consumable,
        notes,
        bump: bump ? duplicate : undefined,
        ownedGear: owned,
        addToGear: gearEnabled && !owned && addToGear,
      });
      queueSnackbar({
        scope: 'catalog',
        message: t('catalog.addedToPackSnack', { pack: packName ?? '' }),
        actionLabel: t('catalog.undo'),
        onAction: undo,
        failureMessage: t('catalog.addFailed'),
      });
      router.back();
    } catch (error) {
      Sentry.captureException(error, {
        tags: { feature: 'catalog', action: 'addToPack' },
        extra: { catalogItemId, packId },
      });
      setAdding(false);
    }
  };

  const header = (canAdd: boolean) => (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <FullScreenDialogHeader
        title={t('catalog.details.title')}
        onClose={() => router.back()}
        onSave={() => void submit(!!duplicate && !separate)}
        canSave={canAdd && !adding}
        saveLabel={
          duplicate && !separate ? t('catalog.details.addAnother') : t('catalog.details.add')
        }
        saveTestID={testIds.items.catalogConfirmAddBtn}
        closeTestID={testIds.catalog.addDetailsClose}
      />
    </>
  );

  if (isLoading) {
    return (
      <View className="flex-1 bg-background">
        {header(false)}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      </View>
    );
  }

  if (isError || !catalogItem) {
    return (
      <View className="flex-1 bg-background">
        {header(false)}
        <ErrorScreen
          title={t('catalog.errorFetchingItem')}
          message={t('catalog.pleaseTryAgain')}
          onRetry={refetch}
          variant="destructive"
        />
      </View>
    );
  }

  if (!packName) {
    return (
      <View className="flex-1 bg-background">
        {header(false)}
        <Text variant="body" className="px-6 py-10 text-center text-muted-foreground">
          {t('catalog.details.packNotFound')}
        </Text>
      </View>
    );
  }

  const weight =
    catalogItem.weight != null
      ? formatGrams(normalize({ weight: catalogItem.weight, unit: catalogItem.weightUnit ?? 'g' }))
      : null;

  return (
    <View className="flex-1 bg-background">
      {header(true)}
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {/* What is being added, and where. */}
        <View className="flex-row items-center gap-4 px-4 py-3">
          <CatalogItemImage
            imageUrl={catalogItem.images?.[0]}
            resizeMode="cover"
            className="h-16 w-16 rounded-xl"
          />
          <View className="flex-1 gap-0.5">
            <Text variant="heading" className="font-medium" numberOfLines={2}>
              {catalogItem.name}
            </Text>
            <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
              {[catalogItem.brand, weight].filter(Boolean).join(' · ')}
            </Text>
            <Text variant="footnote" className="text-primary" numberOfLines={1}>
              {t('catalog.details.goingInto', { pack: packName })}
            </Text>
          </View>
        </View>

        {duplicate ? (
          <Card className="mx-4 my-2 gap-2 p-4">
            <View className="flex-row items-center gap-3">
              <Icon name="information-outline" size={24} color={colors.primary} />
              <Text variant="heading" className="flex-1 font-medium">
                {t('catalog.details.alreadyInPackTitle')}
              </Text>
            </View>
            <Text variant="body" className="text-muted-foreground">
              {separate
                ? t('catalog.details.addingSeparate')
                : t('catalog.details.alreadyInPackBody', {
                    count: duplicate.quantity,
                    pack: packName,
                  })}
            </Text>
            <View className="flex-row flex-wrap justify-end gap-2 pt-1">
              {separate ? (
                <Button
                  variant="text"
                  onPress={() => setSeparate(false)}
                  testID={testIds.catalog.addDetailsAddAnother}
                >
                  <Text>{t('catalog.details.addAnother')}</Text>
                </Button>
              ) : (
                <Button
                  variant="text"
                  onPress={() => setSeparate(true)}
                  testID={testIds.catalog.addDetailsAddSeparate}
                >
                  <Text>{t('catalog.details.addSeparate')}</Text>
                </Button>
              )}
            </View>
          </Card>
        ) : null}

        <QuantityStepper
          label={t('catalog.details.quantity')}
          value={quantity}
          onChange={setQuantity}
          decreaseLabel={t('catalog.decreaseQuantity')}
          increaseLabel={t('catalog.increaseQuantity')}
          testID={testIds.catalog.addDetailsQuantityInput}
          decreaseTestID={testIds.catalog.addDetailsQuantityDecrease}
          increaseTestID={testIds.catalog.addDetailsQuantityIncrease}
        />

        {duplicate && !separate ? null : (
          <>
            <SectionLabel>{t('catalog.details.category')}</SectionLabel>
            <OutlinedField
              label={t('catalog.details.category')}
              placeholder={t('catalog.details.categoryPlaceholder')}
              value={category}
              onChangeText={setCategory}
              autoCapitalize="words"
              testID={testIds.catalog.addDetailsCategoryInput}
            />
            <SuggestionChips
              suggestions={suggestions}
              value={category}
              onPick={setCategory}
              testIDFor={testIds.catalog.addDetailsCategoryChip}
            />

            <SwitchRow
              title={t('catalog.details.worn')}
              body={t('catalog.details.wornBody')}
              value={worn}
              onChange={setWorn}
              testID={testIds.catalog.addDetailsWorn}
            />
            <SwitchRow
              title={t('catalog.details.consumable')}
              body={t('catalog.details.consumableBody')}
              value={consumable}
              onChange={setConsumable}
              testID={testIds.catalog.addDetailsConsumable}
            />

            <SectionLabel>{t('catalog.details.notes')}</SectionLabel>
            <OutlinedField
              label={t('catalog.details.notes')}
              placeholder={t('catalog.details.notesPlaceholder')}
              value={notes}
              onChangeText={setNotes}
              multiline
              testID={testIds.catalog.addDetailsNotes}
            />

            {gearEnabled ? (
              <>
                <SectionLabel>{t('catalog.details.gearInventory')}</SectionLabel>
                {owned ? (
                  <View className="min-h-14 flex-row items-center gap-4 px-4 py-2">
                    <Icon name="check-circle-outline" size={24} color={colors.primary} />
                    <Text variant="body" className="flex-1">
                      {t('catalog.details.inInventory')}
                    </Text>
                  </View>
                ) : (
                  <SwitchRow
                    title={t('catalog.details.addToInventory')}
                    body={t('catalog.details.addToInventoryBody')}
                    value={addToGear}
                    onChange={setAddToGear}
                    testID={testIds.catalog.addDetailsGearSwitch}
                  />
                )}
              </>
            ) : null}
          </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

function SwitchRow({
  title,
  body,
  value,
  onChange,
  testID,
}: {
  title: string;
  body: string;
  value: boolean;
  onChange: (value: boolean) => void;
  testID: string;
}) {
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      android_ripple={{ color: colors.grey5 }}
      className="min-h-[72px] flex-row items-center gap-4 px-4 py-2"
    >
      <View className="flex-1 gap-0.5">
        <Text variant="body">{title}</Text>
        <Text variant="subhead" className="text-muted-foreground">
          {body}
        </Text>
      </View>
      <Toggle value={value} onValueChange={onChange} testID={testID} />
    </Pressable>
  );
}

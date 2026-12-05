import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { Ionicons } from '@expo/vector-icons';
import { use$ } from '@legendapp/state/react';
import { Button } from '@packrat/ui/src/button';
import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { catalogGroupVariantsAtom } from 'expo-app/atoms/catalogGroupAtom';
import { Icon } from 'expo-app/components/Icon';
import { Chip } from 'expo-app/components/initial/Chip';
import { ExpandableText } from 'expo-app/components/initial/ExpandableText';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { ItemLinks } from 'expo-app/features/catalog/components/ItemLinks';
import { ItemReviews } from 'expo-app/features/catalog/components/ItemReviews';
import { SimilarItems } from 'expo-app/features/catalog/components/SimilarItems';
import { newGearId, useGearItems, useGearMutations } from 'expo-app/features/gear/hooks/useGear';
import { formatPrice } from 'expo-app/features/gear/lib/format';
import { findGearForCatalogItem } from 'expo-app/features/gear/utils/gearInventory';
import { PackPickerSheet } from 'expo-app/features/packs/components/PackPickerSheet';
import { packItemsStore, packsStore } from 'expo-app/features/packs/store';
import {
  newShoppingItemId,
  useShoppingList,
  useShoppingListMutations,
} from 'expo-app/features/shopping-list/hooks/useShoppingList';
import { findShoppingItemForCatalog } from 'expo-app/features/shopping-list/utils/shoppingList';
import {
  ExtendedFab,
  FAB_CLEARANCE,
  StatsRow,
} from 'expo-app/features/trip-stats/components/StatsParts';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { usePendingSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { decodeHtmlEntities } from 'expo-app/lib/utils/decodeHtmlEntities';
import { ErrorScreen } from 'expo-app/screens/ErrorScreen';
import { LoadingSpinnerScreen } from 'expo-app/screens/LoadingSpinnerScreen';
import { NotFoundScreen } from 'expo-app/screens/NotFoundScreen';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAtomValue } from 'jotai';
import { useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  Text as RNText,
  ScrollView,
  Share,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CatalogItemImage } from '../components/CatalogItemImage';
import { ImageViewerModal } from '../components/ImageViewerModal';
import { ItemQuestions } from '../components/ItemQuestions';
import { useCatalogItemDetails } from '../hooks';
import { normalizeDescription } from '../lib/normalizeDescription';
import type { CatalogItem } from '../types';
import { defaultCategory, packsHoldingCatalogItem } from '../utils/addToPack';

function VariantRow({ variant }: { variant: CatalogItem }) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { unit, convertWeight } = useWeightUnit();
  const label = [variant.size, variant.color].filter(Boolean).join(' · ');
  return (
    <View className="flex-row items-center justify-between border-b border-border py-3">
      <CatalogItemImage
        imageUrl={variant.images?.[0]}
        className="h-12 w-12 rounded-lg shrink-0 mr-3"
        resizeMode="cover"
      />
      <View className="flex-1 gap-0.5">
        {label ? <Text className="text-sm font-medium text-foreground">{label}</Text> : null}
        <View className="flex-row items-center gap-3">
          {variant.price != null && (
            <Text className="text-sm text-foreground">
              {variant.currency ?? '$'}
              {variant.price.toFixed(2)}
            </Text>
          )}
          {variant.weight != null && (
            <Text className="text-xs text-muted-foreground">
              {convertWeight({ weight: variant.weight ?? 0, fromUnit: variant.weightUnit ?? 'g' })}{' '}
              {unit}
            </Text>
          )}
          {variant.availability && (
            <View className="flex-row items-center gap-0.5">
              <Ionicons
                name={
                  variant.availability === 'in_stock'
                    ? 'checkmark-circle-outline'
                    : 'close-circle-outline'
                }
                size={12}
                color={variant.availability === 'in_stock' ? colors.green : colors.destructive}
              />
              <Text className="text-xs text-muted-foreground">
                {variant.availability === 'in_stock'
                  ? t('catalog.inStock')
                  : t('catalog.outOfStock')}
              </Text>
            </View>
          )}
        </View>
      </View>
      {variant.productUrl ? (
        <Pressable
          onPress={() => Linking.openURL(variant.productUrl as string)}
          className="ml-3 flex-row items-center gap-1 rounded-md border border-border px-3 py-1.5"
        >
          <Text className="text-xs text-foreground">{t('catalog.viewOnRetailerSite')}</Text>
          <Icon name="open-in-new" size={11} color={colors.foreground} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function CatalogItemDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const { data: item, isLoading, isError, refetch } = useCatalogItemDetails(id as string);
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const { unit, convertWeight } = useWeightUnit();
  const MATERIAL_LENGTH_THRESHOLD = 60;

  const gearEnabled = useFeatureFlag('enableGearInventory');
  const shoppingEnabled = useFeatureFlag('enableShoppingList');
  const { data: gear } = useGearItems();
  const gearMutations = useGearMutations();
  const { data: shoppingList } = useShoppingList();
  const shoppingMutations = useShoppingListMutations();
  const packItems = use$(() => Object.values(packItemsStore.get()));
  const packNames = use$(() => {
    const names: Record<string, string> = {};
    for (const pack of Object.values(packsStore.get())) {
      if (!pack.deleted) names[pack.id] = pack.name;
    }
    return names;
  });

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const packSheetRef = useRef<BottomSheetModal>(null);
  const snackbarRef = useRef<SnackbarHandle>(null);
  usePendingSnackbar('catalog', snackbarRef);

  const groupVariants = useAtomValue(catalogGroupVariantsAtom);
  // Show the variants section only when there are multiple variants for this
  // group — i.e. when the user navigated from the grouped catalog list.
  const otherVariants =
    groupVariants.length > 1 ? groupVariants.filter((v) => v.id !== Number(id)) : [];

  const holdingPackIds = useMemo(
    () => [...packsHoldingCatalogItem(packItems, item?.id)].filter((packId) => packNames[packId]),
    [packItems, item?.id, packNames],
  );
  const ownedGear = gearEnabled ? findGearForCatalogItem(gear, item?.id) : undefined;
  const onList = shoppingEnabled ? findShoppingItemForCatalog(shoppingList, item?.id) : undefined;

  const failed = (action: string, error: unknown) => {
    Sentry.captureException(error, { tags: { feature: 'catalog', action } });
    void snackbarRef.current?.show({ message: t('catalog.addFailed') });
  };

  const openGear = (gearId: string) =>
    router.push({ pathname: '/gear-inventory/[id]', params: { id: gearId } });
  const openShoppingItem = (itemId: string) =>
    router.push({ pathname: '/shopping-list/[id]', params: { id: itemId } });

  const addToGear = async (product: CatalogItem) => {
    if (ownedGear) {
      openGear(ownedGear.id);
      return;
    }
    const gearId = newGearId();
    gearMutations
      .create({
        id: gearId,
        name: product.name,
        brand: product.brand,
        category: defaultCategory(product.categories) || null,
        weight: product.weight ?? 0,
        weightUnit: product.weightUnit ?? 'g',
        image: product.images?.[0] ?? null,
        catalogItemId: product.id,
      })
      .catch((error) => failed('addToGear', error));
    const result = await snackbarRef.current?.show({
      message: t('catalog.addedToGear', { name: product.name }),
      actionLabel: t('catalog.undo'),
    });
    if (result === 'actionPerformed') {
      await gearMutations.remove([gearId]).catch((error) => failed('undoAddToGear', error));
    }
  };

  const addToShoppingList = async (product: CatalogItem) => {
    if (onList) {
      openShoppingItem(onList.id);
      return;
    }
    const itemId = newShoppingItemId();
    shoppingMutations
      .create({
        id: itemId,
        name: product.name,
        brand: product.brand,
        category: defaultCategory(product.categories) || null,
        weight: product.weight,
        weightUnit: product.weightUnit,
        image: product.images?.[0] ?? null,
        estimatedPrice: product.price,
        catalogItemId: product.id,
      })
      .catch((error) => failed('addToShoppingList', error));
    const result = await snackbarRef.current?.show({
      message: t('shoppingList.addedToList', { name: product.name }),
      actionLabel: t('catalog.undo'),
    });
    if (result === 'actionPerformed') {
      await shoppingMutations.remove([itemId]).catch((error) => failed('undoShopping', error));
    }
  };

  const share = async (product: CatalogItem) => {
    try {
      await Share.share({
        message: product.productUrl
          ? `${t('catalog.shareMessage', { name: product.name })}\n${product.productUrl}`
          : t('catalog.shareMessage', { name: product.name }),
      });
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'catalog', action: 'share' } });
    }
  };

  if (isLoading) {
    return <LoadingSpinnerScreen />;
  }

  if (isError) {
    return (
      <ErrorScreen
        title={t('catalog.errorLoadingItem')}
        message={t('catalog.pleaseTryAgainLater')}
        onRetry={refetch}
        variant="destructive"
      />
    );
  }

  if (!item) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center">
        <NotFoundScreen
          title={t('catalog.itemNotFound')}
          message={t('catalog.pleaseTryAgainLater')}
        />
      </SafeAreaView>
    );
  }

  const description = normalizeDescription(item.description);
  const hasYours = !!ownedGear || holdingPackIds.length > 0 || !!onList;

  const headerRight = () => (
    <View className="flex-row items-center">
      {shoppingEnabled ? (
        <Pressable
          onPress={() => void addToShoppingList(item)}
          className="p-3"
          accessibilityRole="button"
          accessibilityLabel={
            onList ? t('catalog.onShoppingListAction') : t('catalog.addToShoppingList')
          }
          android_ripple={{ borderless: true, color: colors.grey5 }}
          testID={testIds.catalog.shoppingListAction}
        >
          <Icon
            name={onList ? 'cart-check' : 'cart-plus'}
            size={24}
            color={onList ? colors.primary : colors.foreground}
          />
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => void share(item)}
        className="p-3"
        accessibilityRole="button"
        accessibilityLabel={t('catalog.share')}
        android_ripple={{ borderless: true, color: colors.grey5 }}
        testID={testIds.catalog.shareAction}
      >
        <Icon name="share-variant" size={24} color={colors.foreground} />
      </Pressable>
      {gearEnabled ? (
        <DropdownMenu
          items={[
            createDropdownItem({
              actionKey: 'gear',
              title: ownedGear ? t('catalog.inYourGearAction') : t('catalog.addToGearInventory'),
            }),
          ]}
          onItemPress={() => void addToGear(item)}
          testID={testIds.catalog.overflowMenu}
        >
          <View
            className="p-3"
            accessibilityRole="button"
            accessibilityLabel={t('catalog.moreActions')}
          >
            <Icon name="dots-vertical" size={24} color={colors.foreground} />
          </View>
        </DropdownMenu>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
      <Stack.Screen options={{ headerRight }} />
      <ImageViewerModal
        visible={viewerIndex !== null}
        images={item.images ?? []}
        initialIndex={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
      />
      <ScrollView contentContainerClassName="pb-24">
        {/* Hero image — tap to open full-screen viewer */}
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => (item.images?.length ?? 0) > 0 && setViewerIndex(0)}
        >
          <View>
            <CatalogItemImage
              imageUrl={item.images?.[0]}
              resizeMode="contain"
              className="h-64 w-full"
            />
            {(item.images?.length ?? 0) > 0 && (
              <View
                style={{
                  position: 'absolute',
                  bottom: 8,
                  right: 8,
                  backgroundColor: 'rgba(0,0,0,0.45)',
                  borderRadius: 14,
                  padding: 6,
                }}
              >
                <Icon name="fullscreen" size={16} color="#fff" />
              </View>
            )}
          </View>
        </TouchableOpacity>

        {/* Thumbnail strip — shown when there are multiple images */}
        {(item.images?.length ?? 0) > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingHorizontal: 16, paddingVertical: 8 }}
          >
            {item.images?.map((uri, i) => (
              <TouchableOpacity
                key={`${uri}-${i}`}
                onPress={() => setViewerIndex(i)}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 8,
                  overflow: 'hidden',
                  borderWidth: 1.5,
                  borderColor: colors.grey4,
                }}
              >
                <CatalogItemImage imageUrl={uri} resizeMode="cover" className="h-full w-full" />
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        <View className="bg-background p-4">
          <View className="mb-2">
            <View className="flex-row items-baseline justify-between">
              <View className="flex-1">
                <Text className="text-2xl font-bold text-foreground">{item.name}</Text>
              </View>
              {item.ratingValue ? (
                <View className="flex-row items-center">
                  <Icon name="star" size={16} color={colors.yellow} />
                  <Text className="ml-1 text-sm text-muted-foreground">
                    {item.ratingValue.toFixed(1)}
                    {item.reviewCount ? ` (${item.reviewCount})` : ''}
                  </Text>
                </View>
              ) : null}
            </View>
            {item.brand || item.model ? (
              <Text className="text-sm text-muted-foreground">
                {[item.brand, item.model].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>

          {item.price ? (
            <Text className="mb-4 text-xl text-foreground">
              {formatPrice(item.price, item.currency)}
            </Text>
          ) : null}

          {item.categories && item.categories.length > 0 && (
            <View className="mb-4">
              <Text className="mb-2 text-xs uppercase text-muted-foreground">
                {t('catalog.categoriesLabel')}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {item.categories.map((category: string) => (
                  <Chip key={category} textClassName="text-xs" variant="outline">
                    <Text> {decodeHtmlEntities(category)}</Text>
                  </Chip>
                ))}
              </View>
            </View>
          )}

          <View className="mb-4 flex-row flex-wrap gap-1">
            <View className="mb-2 mr-4">
              <Text className="text-xs uppercase text-muted-foreground">
                {t('catalog.weightLabel')}
              </Text>
              <Chip textClassName="text-center" variant="secondary">
                <RNText>
                  {item.weight != null
                    ? `${convertWeight({ weight: item.weight, fromUnit: item.weightUnit ?? 'g' })} ${unit}`
                    : t('catalog.notSpecified')}
                </RNText>
              </Chip>
            </View>

            {item.material && (
              <View className="mb-2 mr-4">
                <Text className="text-xs uppercase text-muted-foreground">
                  {t('catalog.materialLabel')}
                </Text>
                {item.material.length < MATERIAL_LENGTH_THRESHOLD ? (
                  <Chip textClassName="text-center" variant="secondary">
                    <RNText>{item.material}</RNText>
                  </Chip>
                ) : (
                  <ExpandableText text={item.material} />
                )}
              </View>
            )}
          </View>

          {item.availability && (
            <View className="mb-4 flex-row items-center">
              <Ionicons
                name={
                  item.availability === 'in_stock'
                    ? 'checkmark-circle-outline'
                    : item.availability === 'out_of_stock'
                      ? 'close-circle-outline'
                      : 'time-outline'
                }
                size={16}
                color={
                  item.availability === 'in_stock'
                    ? '#22c55e' // green
                    : item.availability === 'out_of_stock'
                      ? '#ef4444' // red
                      : '#f59e0b' // amber for preorder
                }
              />
              <Text className="ml-1 text-sm text-foreground">
                {item.availability === 'in_stock'
                  ? t('catalog.inStock')
                  : item.availability === 'out_of_stock'
                    ? t('catalog.outOfStock')
                    : t('catalog.preorder')}
              </Text>
            </View>
          )}

          {/* Yours: the user's own relationship to this product. */}
          {hasYours ? (
            <View className="mb-4 gap-2">
              <Text variant="callout" accessibilityRole="header">
                {t('catalog.yours')}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {ownedGear ? (
                  <YoursChip
                    icon="bag-personal-outline"
                    label={t('catalog.inYourGear')}
                    onPress={() => openGear(ownedGear.id)}
                    testID={testIds.catalog.yoursGear}
                  />
                ) : null}
                {holdingPackIds.length === 1 && holdingPackIds[0] ? (
                  <YoursChip
                    icon="bag-checked"
                    label={t('catalog.inNPacks', { count: 1 })}
                    onPress={() =>
                      router.push({
                        pathname: '/pack/[id]',
                        params: { id: holdingPackIds[0] ?? '' },
                      })
                    }
                    testID={testIds.catalog.yoursPacks}
                  />
                ) : holdingPackIds.length > 1 ? (
                  <DropdownMenu
                    items={holdingPackIds.map((packId) =>
                      createDropdownItem({ actionKey: packId, title: packNames[packId] ?? '' }),
                    )}
                    onItemPress={(menuItem) =>
                      router.push({ pathname: '/pack/[id]', params: { id: menuItem.actionKey } })
                    }
                    testID={testIds.catalog.yoursPacks}
                  >
                    <YoursChip
                      icon="bag-checked"
                      label={t('catalog.inNPacks', { count: holdingPackIds.length })}
                    />
                  </DropdownMenu>
                ) : null}
                {onList ? (
                  <YoursChip
                    icon="cart-check"
                    label={t('catalog.onShoppingList')}
                    onPress={() => openShoppingItem(onList.id)}
                    testID={testIds.catalog.yoursShoppingList}
                  />
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Where to buy */}
          {item.productUrl ? (
            <View className="mb-4 gap-1">
              <Text variant="callout" accessibilityRole="header">
                {t('catalog.whereToBuy')}
              </Text>
              <StatsRow
                inset={false}
                icon="storefront-outline"
                title={item.seller || item.brand || t('catalog.sellerFallback')}
                subtitle={
                  item.availability === 'in_stock'
                    ? t('catalog.inStock')
                    : item.availability === 'out_of_stock'
                      ? t('catalog.outOfStock')
                      : item.availability === 'preorder'
                        ? t('catalog.preorder')
                        : null
                }
                trailing={
                  <View className="flex-row items-center gap-3">
                    {item.price != null ? (
                      <Text
                        variant="body"
                        numberOfLines={1}
                        className="font-semibold"
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {formatPrice(item.price, item.currency)}
                      </Text>
                    ) : null}
                    <Button
                      variant="tonal"
                      className="gap-2 pl-6 pr-4"
                      onPress={() => void Linking.openURL(item.productUrl)}
                      testID={testIds.catalog.viewRetailerBtn}
                    >
                      <Text numberOfLines={1}>{t('catalog.visitSite')}</Text>
                      <Icon name="open-in-new" size={18} color={colors.secondaryForeground} />
                    </Button>
                  </View>
                }
              />
            </View>
          ) : null}

          {description ? (
            <View className="mb-4 gap-2">
              <Text variant="callout" accessibilityRole="header">
                {t('catalog.description')}
              </Text>
              <Text className="text-foreground">{description}</Text>
            </View>
          ) : null}

          {item.techs && Object.keys(item.techs).length > 0 && (
            <View className="mt-4">
              <Text variant="callout" className="mb-2">
                {t('catalog.specifications')}
              </Text>
              <View className="rounded-lg p-3 py-0 gap-4">
                {Object.entries(item.techs).map(([key, value]) => (
                  <View key={key} className="gap-1">
                    <Text className="text-xs text-muted-foreground uppercase">{key}</Text>
                    <Text className="font-medium text-foreground">{String(value)}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Variants Section */}
          {otherVariants.length > 0 && (
            <View className="mt-8">
              <Text variant="callout">{t('catalog.variantsSection')}</Text>
              <View>
                {otherVariants.map((variant) => (
                  <VariantRow key={variant.id} variant={variant} />
                ))}
              </View>
            </View>
          )}

          {/* Links Section */}
          {item.links && item.links.length > 0 && <ItemLinks links={item.links} />}

          {/* Reviews Section */}
          {item.reviews && item.reviews.length > 0 && (
            <View className="mt-2">
              <ItemReviews reviews={item.reviews} />
            </View>
          )}

          <ItemQuestions qas={item.qas} faqs={item.faqs} />

          {item.usageCount && item.usageCount > 0 ? (
            <View className="mt-8">
              <StatsRow
                inset={false}
                icon="account-group-outline"
                title={t('catalog.usedInOtherPacks', { count: item.usageCount })}
                subtitle={t('catalog.usedInOtherPacksBody')}
              />
            </View>
          ) : null}

          {/* Similar Items Section */}
          <SimilarItems
            catalogItemId={item.id.toString()}
            itemName={item.name}
            limit={5}
            threshold={0.1}
          />
        </View>
      </ScrollView>
      <ExtendedFab
        icon="bag-personal-plus-outline"
        label={t('catalog.addToPack')}
        onPress={() => packSheetRef.current?.present()}
        testID={testIds.catalog.addToPackBtn}
      />
      <PackPickerSheet
        ref={packSheetRef}
        checkedPackIds={new Set(holdingPackIds)}
        onSelect={(pack) => {
          packSheetRef.current?.dismiss();
          router.push({
            pathname: '/catalog/add-to-pack/details',
            params: { catalogItemId: String(item.id), packId: pack.id },
          });
        }}
      />
      <Snackbar
        ref={snackbarRef}
        testID={testIds.catalog.detailSnackbar}
        bottomOffset={FAB_CLEARANCE}
      />
    </SafeAreaView>
  );
}

/** A Material 3 assist chip that opens what it names. */
function YoursChip({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: string;
  label: string;
  onPress?: () => void;
  testID?: string;
}) {
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      android_ripple={{ color: colors.grey5 }}
      className="h-8 flex-row items-center gap-2 overflow-hidden rounded-lg border border-border px-3"
      testID={testID}
    >
      <Icon name={icon} size={18} color={colors.primary} />
      <Text variant="subhead" className="font-medium">
        {label}
      </Text>
    </Pressable>
  );
}

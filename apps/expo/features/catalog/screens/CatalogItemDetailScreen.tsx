import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { use$ } from '@legendapp/state/react';
import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import { capitalize } from '@packrat/utils';
import * as Sentry from '@sentry/react-native';
import { catalogGroupVariantsAtom } from 'expo-app/atoms/catalogGroupAtom';
import { Icon } from 'expo-app/components/Icon';
import { ExpandableText } from 'expo-app/components/initial/ExpandableText';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { ItemLinks } from 'expo-app/features/catalog/components/ItemLinks';
import { ItemReviews } from 'expo-app/features/catalog/components/ItemReviews';
import { SimilarItems } from 'expo-app/features/catalog/components/SimilarItems';
import {
  formatOfferSubtitle,
  summarizeCatalogOffers,
} from 'expo-app/features/catalog/utils/offers';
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
import { Linking, Pressable, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CatalogItemImage } from '../components/CatalogItemImage';
import { ImageViewerModal } from '../components/ImageViewerModal';
import { ItemQuestions } from '../components/ItemQuestions';
import { useCatalogItemDetails } from '../hooks';
import { normalizeDescription } from '../lib/normalizeDescription';
import type { CatalogItem } from '../types';
import { defaultCategory, packsHoldingCatalogItem } from '../utils/addToPack';

function VariantRow({ variant }: { variant: CatalogItem }) {
  const { colors } = useColorScheme();
  const { unit, convertWeight } = useWeightUnit();
  const label = [variant.size, variant.color].filter(Boolean).join(' · ');
  const url = variant.productUrl;
  return (
    <Pressable
      onPress={url ? () => void Linking.openURL(url) : undefined}
      disabled={!url}
      accessibilityRole={url ? 'link' : undefined}
      android_ripple={{ color: colors.grey5 }}
      className="flex-row items-center justify-between border-b border-border py-3"
    >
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
        </View>
      </View>
      {url ? <Icon name="open-in-new" size={20} color={colors.grey} /> : null}
    </Pressable>
  );
}

export function CatalogItemDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const { data: item, isLoading, isError, refetch } = useCatalogItemDetails(id as string);
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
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
  usePendingSnackbar({ scope: 'catalog', ref: snackbarRef });

  const groupVariants = useAtomValue(catalogGroupVariantsAtom);
  // Show the variants section only when there are multiple variants for this
  // group — i.e. when the user navigated from the grouped catalog list.
  const otherVariants =
    groupVariants.length > 1 ? groupVariants.filter((v) => v.id !== Number(id)) : [];

  const holdingPackIds = useMemo(
    () =>
      [...packsHoldingCatalogItem({ packItems, catalogItemId: item?.id })].filter(
        (packId) => packNames[packId],
      ),
    [packItems, item?.id, packNames],
  );
  const ownedGear = gearEnabled
    ? findGearForCatalogItem({ items: gear, catalogItemId: item?.id })
    : undefined;
  const onList = shoppingEnabled
    ? findShoppingItemForCatalog({ items: shoppingList, catalogItemId: item?.id })
    : undefined;

  const failed = ({ action, error }: { action: string; error: unknown }) => {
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
      .catch((error) => failed({ action: 'addToGear', error }));
    const result = await snackbarRef.current?.show({
      message: t('catalog.addedToGear', { name: product.name }),
      actionLabel: t('catalog.undo'),
    });
    if (result === 'actionPerformed') {
      await gearMutations
        .remove([gearId])
        .catch((error) => failed({ action: 'undoAddToGear', error }));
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
      .catch((error) => failed({ action: 'addToShoppingList', error }));
    const result = await snackbarRef.current?.show({
      message: t('shoppingList.addedToList', { name: product.name }),
      actionLabel: t('catalog.undo'),
    });
    if (result === 'actionPerformed') {
      await shoppingMutations
        .remove([itemId])
        .catch((error) => failed({ action: 'undoShopping', error }));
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
      <ScrollView {...appBarScroll} contentContainerClassName="pb-24">
        {/* Product stage: a large photo on white, as in Google Shopping and the App Store */}
        <Pressable
          onPress={() => (item.images?.length ?? 0) > 0 && setViewerIndex(0)}
          className="mx-4 mt-2"
          accessibilityRole="imagebutton"
          accessibilityLabel={item.name}
        >
          <CatalogItemImage
            imageUrl={item.images?.[0]}
            resizeMode="contain"
            className="h-72 w-full rounded-3xl bg-white"
          />
          {(item.images?.length ?? 0) > 0 ? (
            <View
              className="absolute right-3 bottom-3 h-8 w-8 items-center justify-center rounded-full"
              style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}
            >
              <Icon name="fullscreen" size={18} color="#fff" />
            </View>
          ) : null}
        </Pressable>
        {(item.images?.length ?? 0) > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: 8 }}
          >
            {item.images?.map((uri, i) => (
              <Pressable
                key={`${uri}-${i}`}
                onPress={() => setViewerIndex(i)}
                className="h-14 w-14"
                accessibilityRole="imagebutton"
              >
                <CatalogItemImage
                  imageUrl={uri}
                  resizeMode="contain"
                  className="h-full w-full rounded-xl bg-white"
                />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {/* Title block and key facts, as on iOS: name, brand, rating, then Weight, Price and
            Category tiles two to a row. */}
        <View className="gap-1.5 px-4 pt-4">
          <Text variant="title2" className="font-bold">
            {item.name}
          </Text>
          {item.brand || item.model ? (
            <Text variant="callout" className="text-primary">
              {[item.brand, item.model].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          {item.ratingValue ? (
            <View
              className="flex-row items-center gap-1"
              accessible
              accessibilityLabel={`${item.ratingValue.toFixed(1)} ${t('catalog.rating')}`}
            >
              <StarRow value={item.ratingValue} color={colors.primary} empty={colors.grey3} />
              <Text variant="callout">{item.ratingValue.toFixed(1)}</Text>
              {item.reviewCount ? (
                <Text variant="caption1" className="text-muted-foreground">
                  ({t('catalog.reviewsCount', { count: item.reviewCount })})
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        <View className="flex-row flex-wrap gap-2.5 px-4 pt-5">
          {[
            item.weight != null
              ? {
                  key: 'weight',
                  icon: 'scale',
                  label: t('catalog.weight'),
                  value: `${convertWeight({ weight: item.weight, fromUnit: item.weightUnit ?? 'g' })} ${unit}`,
                }
              : null,
            item.price
              ? {
                  key: 'price',
                  icon: 'tag-outline',
                  label: t('catalog.price'),
                  value: formatPrice({ value: item.price, currencyCode: item.currency }),
                }
              : null,
            item.categories?.[0]
              ? {
                  key: 'category',
                  icon: 'view-grid-outline',
                  label: t('catalog.category'),
                  value: capitalize(decodeHtmlEntities(item.categories[0])),
                }
              : null,
          ]
            .filter((fact) => fact !== null)
            .map((fact) => (
              <View
                key={fact.key}
                className="gap-1 rounded-xl p-3"
                style={{ backgroundColor: colors.grey5, flexBasis: '47%', flexGrow: 1 }}
                accessible
              >
                <View className="flex-row items-center gap-1">
                  <Icon name={fact.icon} size={14} color={colors.grey2} />
                  <Text variant="caption1" className="text-muted-foreground">
                    {fact.label}
                  </Text>
                </View>
                <Text variant="body" className="font-semibold" numberOfLines={2}>
                  {fact.value}
                </Text>
              </View>
            ))}
        </View>
        {item.usageCount && item.usageCount > 0 ? (
          <Text variant="footnote" className="px-4 pt-3 text-muted-foreground">
            {t('catalog.inPacksCount', { count: item.usageCount })}
          </Text>
        ) : null}

        <View className="p-4">
          {item.categories && item.categories.length > 1 ? (
            <View className="mb-4 gap-1">
              <Text variant="callout" className="font-medium" accessibilityRole="header">
                {t('catalog.categories')}
              </Text>
              <Text variant="body">
                {item.categories.map((category) => decodeHtmlEntities(category)).join(', ')}
              </Text>
            </View>
          ) : null}
          {item.material ? (
            <View className="mb-4 gap-1">
              <Text variant="callout" className="font-medium" accessibilityRole="header">
                {t('catalog.material')}
              </Text>
              {item.material.length < MATERIAL_LENGTH_THRESHOLD ? (
                <Text variant="body">{item.material}</Text>
              ) : (
                <ExpandableText text={item.material} />
              )}
            </View>
          ) : null}
          {/* Yours: the user's own relationship to this product. */}
          {hasYours ? (
            <View className="mb-4 gap-2">
              <Text variant="callout" className="font-medium" accessibilityRole="header">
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
          {(() => {
            const offerSummary = summarizeCatalogOffers({
              item,
              fallbackSeller: t('catalog.sellerFallback'),
            });
            if (offerSummary.listings.length === 0) return null;
            const availabilityLabels = {
              in_stock: t('catalog.inStock'),
              out_of_stock: t('catalog.outOfStock'),
              preorder: t('catalog.preorder'),
            };
            const summaryLabel =
              offerSummary.storeCount > 1
                ? offerSummary.lowestPrice
                  ? t('catalog.availableFromStoresFromPrice', {
                      count: offerSummary.storeCount,
                      price: formatPrice({
                        value: offerSummary.lowestPrice.value,
                        currencyCode: offerSummary.lowestPrice.currency,
                      }),
                    })
                  : t('catalog.availableFromStores', { count: offerSummary.storeCount })
                : null;
            return (
              <View className="mb-4 gap-1.5">
                <Text variant="callout" className="font-medium" accessibilityRole="header">
                  {t('catalog.whereToBuy')}
                </Text>
                {summaryLabel ? (
                  <Text variant="footnote" className="text-muted-foreground">
                    {summaryLabel}
                  </Text>
                ) : null}
                {offerSummary.listings.map((listing, index) => (
                  <StatsRow
                    key={listing.id}
                    inset={false}
                    icon="storefront-outline"
                    title={listing.storeName}
                    subtitle={formatOfferSubtitle({
                      listing,
                      formatPrice,
                      availabilityLabels,
                    })}
                    trailing={<Icon name="open-in-new" size={20} color={colors.grey} />}
                    onPress={() => void Linking.openURL(listing.productUrl)}
                    testID={index === 0 ? testIds.catalog.viewRetailerBtn : undefined}
                  />
                ))}
              </View>
            );
          })()}

          {description ? (
            <View className="mb-4 gap-2">
              <Text variant="callout" className="font-medium" accessibilityRole="header">
                {t('catalog.description')}
              </Text>
              <Text className="text-foreground">{description}</Text>
            </View>
          ) : null}

          {item.techs && Object.keys(item.techs).length > 0 && (
            <View className="mt-4">
              <Text variant="callout" className="mb-2 font-medium" accessibilityRole="header">
                {t('catalog.specifications')}
              </Text>
              <View className="overflow-hidden rounded-xl" style={{ backgroundColor: colors.card }}>
                {Object.entries(item.techs).map(([key, value], index) => (
                  <View
                    key={key}
                    className="flex-row gap-4 px-4 py-3"
                    style={
                      index > 0 ? { borderTopWidth: 1, borderTopColor: colors.grey5 } : undefined
                    }
                  >
                    <Text variant="subhead" className="w-2/5 text-muted-foreground">
                      {key}
                    </Text>
                    <Text variant="subhead" className="flex-1">
                      {String(value)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Variants Section */}
          {otherVariants.length > 0 && (
            <View className="mt-8">
              <Text variant="callout" className="font-medium" accessibilityRole="header">
                {t('catalog.variantsSection')}
              </Text>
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

/** Five stars filled to the rating, in whole and half steps. */
function StarRow({ value, color, empty }: { value: number; color: string; empty: string }) {
  return (
    <View className="flex-row">
      {[1, 2, 3, 4, 5].map((star) => {
        const name =
          value >= star ? 'star' : value >= star - 0.5 ? 'star-half-full' : 'star-outline';
        return (
          <Icon key={star} name={name} size={16} color={name === 'star-outline' ? empty : color} />
        );
      })}
    </View>
  );
}

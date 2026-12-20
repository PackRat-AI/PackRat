import { assertNonNull } from '@packrat/guards';
import { useActionSheet } from '@packrat/ui/src/action-sheet';
import { showAlert } from '@packrat/ui/src/alert-host';
import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import * as Burnt from 'burnt';
import { appAlert } from 'expo-app/app/_layout';
import { ErrorState } from 'expo-app/components/ErrorState';
import { Icon } from 'expo-app/components/Icon';
import { type SelectedImage, useImagePicker } from 'expo-app/features/packs/hooks/useImagePicker';
import { useAddCatalogItemsToSharedPack } from 'expo-app/features/shared-packs/hooks/useSharedItemPhotos';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { handlePermissionDenied } from 'expo-app/lib/permissions/permissionDeniedAlert';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CatalogItem, CatalogItemWithPackItemFields } from '../../catalog/types';
import { HorizontalCatalogItemCard } from '../components/HorizontalCatalogItemCard';
import { useBulkAddCatalogItems } from '../hooks';
import { useImageDetection } from '../hooks/useImageDetection';

export function ItemsScanScreen() {
  const { t } = useTranslation();
  const appBarScroll = useTopAppBarScroll();
  const router = useRouter();
  const { colors } = useColorScheme();
  const { packId, remote, ...fileInfo } = useLocalSearchParams();
  const [hasRunInitialScanOnMount, setHasRunInitialScanOnMount] = useState(false);
  // safe-cast: expo-router query params are untyped strings; fileInfo carries uri/fileName/type
  const { selectedImage, pickImage, takePhoto } = useImagePicker(fileInfo as SelectedImage);
  const { showActionSheetWithOptions } = useActionSheet();
  const [selectedCatalogItems, setSelectedCatalogItems] = useState<Set<number>>(new Set());
  const insets = useSafeAreaInsets();

  const { mutate: scanImage, isPending: isScanning, data } = useImageDetection();
  const { addItemsToPack } = useBulkAddCatalogItems();
  // A pack shared with me takes its items through the API rather than my local store.
  const addToSharedPack = useAddCatalogItemsToSharedPack(packId as string);

  const handleAnalyzeImage = useCallback(async () => {
    assertNonNull(selectedImage);
    scanImage({
      selectedImage,
      matchLimit: 1,
    });

    setSelectedCatalogItems(new Set()); // Reset selection when analyzing new image
  }, [selectedImage, scanImage]);

  useEffect(() => {
    if (!hasRunInitialScanOnMount) {
      handleAnalyzeImage();
      setHasRunInitialScanOnMount(true);
    }
  }, [handleAnalyzeImage, hasRunInitialScanOnMount]);

  // Auto-select all detected catalog items by default after scan completes
  useEffect(() => {
    if (data?.length && selectedCatalogItems.size === 0) {
      const ids = new Set<number>();
      for (const detection of data) {
        for (const match of detection.catalogMatches) {
          ids.add(match.id);
        }
      }
      setSelectedCatalogItems(ids);
    }
  }, [data, selectedCatalogItems.size]);

  const handleAddImage = () => {
    const options = ['Take Photo', 'Choose from Library', 'Cancel'];
    const cancelButtonIndex = 2;

    showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex,
        containerStyle: {
          backgroundColor: colors.card,
          paddingBottom: insets.bottom,
        },
        textStyle: {
          color: colors.foreground,
        },
      },
      async (selectedIndex) => {
        try {
          switch (selectedIndex) {
            case 0: {
              // Take Photo
              const file = await takePhoto();
              if (!file) return;
              break;
            }
            case 1: {
              // Choose from Library
              const file = await pickImage();
              if (!file) return;
              break;
            }
            case cancelButtonIndex:
              // Canceled
              return;
          }
          handleAnalyzeImage();
        } catch (err) {
          if (handlePermissionDenied(err)) return;
          Sentry.captureException(err, { tags: { feature: 'packs', action: 'scanItemsImage' } });
          appAlert.current?.alert({
            title: t('common.error'),
            message: t('packs.failedToProcessImage'),
            buttons: [{ text: t('common.ok'), style: 'default' }],
          });
        }
      },
    );
  };

  const handleCatalogItemToggle = (item: CatalogItem) => {
    const newSelected = new Set(selectedCatalogItems);
    if (newSelected.has(item.id)) {
      newSelected.delete(item.id);
    } else {
      newSelected.add(item.id);
    }
    setSelectedCatalogItems(newSelected);
  };

  // Get all catalog items from analysis results with their similarity scores
  const allCatalogItems: (CatalogItemWithPackItemFields & { similarity: number })[] =
    data?.flatMap((item) =>
      item.catalogMatches.map((match) => ({
        ...match,
        description: match.description || item.detected.description,
        similarity: match.similarity * item.detected.confidence,
        quantity: item.detected.quantity,
        consumable: item.detected.consumable,
        worn: item.detected.worn,
        category: item.detected.category,
      })),
    ) || [];

  // Get unique catalog items (in case same item matches multiple detections)
  const uniqueCatalogItems = allCatalogItems.reduce(
    (acc, item) => {
      const existing = acc.find((existing) => existing.id === item.id);
      if (!existing || item.similarity > existing.similarity) {
        acc = acc.filter((existing) => existing.id !== item.id);
        acc.push(item);
      }
      return acc;
    },
    [] as (CatalogItemWithPackItemFields & { similarity: number })[],
  );

  const selectedCatalogItemsList = uniqueCatalogItems.filter((item) =>
    selectedCatalogItems.has(item.id),
  );

  const handleCatalogItemsSelected = async () => {
    router.back();
    try {
      if (remote === '1') await addToSharedPack(selectedCatalogItemsList);
      else
        await addItemsToPack({ packId: packId as string, catalogItems: selectedCatalogItemsList });
    } catch {
      showAlert({ title: t('common.error'), message: t('catalog.somethingWentWrong') });
      return;
    }
    Burnt.toast({
      title: `Added ${selectedCatalogItemsList.length} items to your pack`,
      preset: 'done',
    });
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('packs.scanItemsFromPhoto'),
          headerBackVisible: true,
        }}
      />

      <View className="flex-row items-center justify-between bg-card px-4 py-2 border border-border rounded-md">
        <Image
          source={{ uri: selectedImage?.uri }}
          className="h-24 w-24 rounded-lg"
          resizeMode="cover"
        />
        <Button variant="secondary" onPress={handleAddImage}>
          <Text>{t('packs.change')}</Text>
        </Button>
      </View>

      <ScrollView {...appBarScroll} className="flex-1 bg-background">
        {isScanning ? (
          <View className="items-center mt-32 justify-center py-4">
            <ActivityIndicator size="large" color={colors.primary} />
            <Text className="ml-2 text-muted-foreground">{t('packs.scanningForItems')}</Text>
          </View>
        ) : data ? (
          uniqueCatalogItems.length > 0 ? (
            <View className="gap-2 p-4">
              <Text variant="footnote">Identified {uniqueCatalogItems.length} items</Text>
              {uniqueCatalogItems.map((item) => (
                <HorizontalCatalogItemCard
                  key={item.id}
                  item={item}
                  selected={selectedCatalogItems.has(item.id)}
                  onSelect={handleCatalogItemToggle}
                />
              ))}
            </View>
          ) : (
            <View className="flex-1 items-center justify-center px-8 py-16">
              <View className="items-center mb-8">
                <View className="bg-neutral-300 dark:bg-neutral-600 rounded-full p-6 mb-4">
                  <Icon name="camera-outline" size={48} color={colors.grey} />
                </View>
                <Text className="text-xl font-semibold text-center mb-2">
                  {t('packs.noItemsFound')}
                </Text>
                <Text className="text-center text-muted-foreground text-base leading-6" wrap>
                  {t('packs.weCouldntIdentify')}
                </Text>
              </View>

              <View className="w-full gap-3 mb-4">
                <Text className="text-sm font-medium text-foreground mb-2">
                  {t('packs.tipsForBetterScanning')}
                </Text>
                <View className="flex-row items-start gap-3 mb-2">
                  <View className="bg-primary/10 rounded-full p-1.5 mt-0.5">
                    <Icon name="lightbulb" size={12} color={colors.primary} />
                  </View>
                  <Text className="flex-1 text-sm text-muted-foreground" wrap>
                    {t('packs.spreadItemsContrast')}
                  </Text>
                </View>
                <View className="flex-row items-start gap-3 mb-2">
                  <View className="bg-primary/10 rounded-full p-1.5 mt-0.5">
                    <Icon
                      materialIcon={{ type: 'MaterialIcons', name: 'wb-sunny' }}
                      ios={{ name: 'sun.max' }}
                      size={12}
                      color={colors.primary}
                    />
                  </View>
                  <Text className="flex-1 text-sm text-muted-foreground" wrap>
                    {t('packs.useGoodLighting')}
                  </Text>
                </View>
                <View className="flex-row items-start gap-3 mb-2">
                  <View className="bg-primary/10 rounded-full p-1.5 mt-0.5">
                    <Icon name="eye" size={12} color={colors.primary} />
                  </View>
                  <Text className="flex-1 text-sm text-muted-foreground" wrap>
                    {t('packs.ensureItemsVisible')}
                  </Text>
                </View>
              </View>

              <View className="w-full">
                <Button variant="secondary" onPress={handleAddImage}>
                  <Text>{t('packs.tryAnotherPhoto')}</Text>
                </Button>
              </View>
            </View>
          )
        ) : (
          <ErrorState
            title={t('packs.anErrorOccurred')}
            text={t('packs.pleaseTryAgain')}
            onRetry={handleAnalyzeImage}
            className="mt-36"
          />
        )}
      </ScrollView>
      {/* Action Button */}
      {uniqueCatalogItems && uniqueCatalogItems.length > 0 && (
        <View className="border-t border-border p-4 pb-8">
          <Button
            onPress={handleCatalogItemsSelected}
            disabled={!data || selectedCatalogItems.size === 0}
            className="w-full"
            variant="tonal"
          >
            <Text>
              {t('packs.add')} {selectedCatalogItems.size}{' '}
              {selectedCatalogItems.size > 1 ? t('packs.itemsTitleCase') : t('packs.itemTitleCase')}
            </Text>
          </Button>
        </View>
      )}
    </>
  );
}

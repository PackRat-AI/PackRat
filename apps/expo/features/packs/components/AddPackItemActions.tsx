import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { fromZod, isFunction } from '@packrat/guards';
import { WeightUnitSchema } from '@packrat/schemas/constants';
import { useActionSheet } from '@packrat/ui/src/action-sheet';
import { showAlert } from '@packrat/ui/src/alert-host';
import { Sheet, SheetView } from '@packrat/ui/src/bottom-sheet';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { isAuthed } from 'expo-app/features/auth/store';
import { CatalogBrowserModal } from 'expo-app/features/catalog/components';
import { useRecentlyUsedCatalogItems } from 'expo-app/features/catalog/hooks/useRecentlyUsedCatalogItems';
import type { CatalogItem } from 'expo-app/features/catalog/types';
import { useSharedPackItemActions } from 'expo-app/features/shared-packs/hooks/useSharedPackItemActions';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { handlePermissionDenied } from 'expo-app/lib/permissions/permissionDeniedAlert';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBulkAddCatalogItems, useImagePicker } from '../hooks';

interface AddPackItemActionsProps {
  packId: string;
  /**
   * A pack shared with me: items go straight to the API, so only the catalog and manual entry
   * are offered (gear and photo scans write to my local store).
   */
  remote?: boolean;
}

export default React.forwardRef<BottomSheetModal, AddPackItemActionsProps>(
  function AddPackItemActions({ packId, remote = false }, ref) {
    const { t } = useTranslation();
    const [isCatalogModalVisible, setIsCatalogModalVisible] = React.useState(false);
    const { pickImage, takePhoto } = useImagePicker();
    const { showActionSheetWithOptions } = useActionSheet();
    const { colors } = useColorScheme();
    const insets = useSafeAreaInsets();

    const gearEnabled = useFeatureFlag('enableGearInventory');

    const { addItemsToPack } = useBulkAddCatalogItems();
    const sharedItemActions = useSharedPackItemActions(packId);
    const { trackRecentlyUsed } = useRecentlyUsedCatalogItems();

    const handleAddFromPhoto = async () => {
      ref && !isFunction(ref) && ref.current?.close();

      if (!isAuthed.peek()) {
        return router.push({
          pathname: '/auth',
          params: {
            redirectTo: `/pack/${packId}`,
            showSignInCopy: 'true',
          },
        });
      }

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
                const fileInfo = await takePhoto();
                if (fileInfo)
                  router.push({
                    pathname: '/pack/items-scan',
                    params: { packId, ...fileInfo },
                  });
                break;
              }
              case 1: {
                const fileInfo = await pickImage();
                if (fileInfo)
                  router.push({
                    pathname: '/pack/items-scan',
                    params: { packId, ...fileInfo },
                  });
                break;
              }
              case cancelButtonIndex:
                return;
            }
          } catch (err) {
            if (handlePermissionDenied(err)) return;
            console.error('Error handling image:', err);
          }
        },
      );
    };

    const handleAddFromCatalog = async () => {
      ref && !isFunction(ref) && ref.current?.close();

      if (!isAuthed.peek()) {
        return router.push({
          pathname: '/auth',
          params: {
            redirectTo: `/pack/${packId}`,
            showSignInCopy: 'true',
          },
        });
      }

      setIsCatalogModalVisible(true);
    };

    const handleCatalogItemsSelected = async (catalogItems: CatalogItem[]) => {
      if (catalogItems.length > 0) {
        trackRecentlyUsed(catalogItems);
        try {
          if (remote) {
            for (const catalogItem of catalogItems) {
              await sharedItemActions.createItem.mutateAsync({
                name: catalogItem.name,
                description: catalogItem.description ?? undefined,
                weight: catalogItem.weight || 0,
                weightUnit: fromZod(WeightUnitSchema)(catalogItem.weightUnit) ?? 'g',
                quantity: 1,
                category: catalogItem.categories?.[0] ?? '',
                consumable: false,
                worn: false,
                image: catalogItem.images?.[0] ?? null,
                catalogItemId: catalogItem.id,
              });
            }
            return;
          }
          await addItemsToPack({ packId, catalogItems });
        } catch (error) {
          console.error('Error adding catalog items to pack:', error);
          showAlert({ title: t('common.error'), message: t('catalog.somethingWentWrong') });
        }
      }
    };

    return (
      <>
        <Sheet
          ref={ref}
          enableDynamicSizing={true}
          enablePanDownToClose
          backgroundStyle={{ backgroundColor: colors.card }}
        >
          <SheetView className="flex-1 px-4" style={{ flex: 1 }}>
            <View className="gap-2 mb-4">
              {gearEnabled && !remote ? (
                <TouchableOpacity
                  testID={testIds.items.addFromGearOption}
                  className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                  onPress={() => {
                    ref && !isFunction(ref) && ref.current?.close();
                    router.push({ pathname: '/gear-inventory/pick', params: { packId } });
                  }}
                >
                  <Icon name="bag-personal-outline" size={20} color={colors.foreground} />
                  <Text className="text-center font-medium">{t('packs.addFromGearInventory')}</Text>
                  <View className="ml-auto">
                    <Icon name="chevron-right" size={20} color={colors.grey2} />
                  </View>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                testID={testIds.items.addFromCatalogOption}
                className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                onPress={handleAddFromCatalog}
              >
                <Icon name="cart-outline" size={20} color={colors.foreground} />
                <Text className="text-center font-medium">{t('packs.addFromCatalog')}</Text>
                <View className="ml-auto">
                  <Icon name="chevron-right" size={20} color={colors.grey2} />
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                testID={testIds.items.addManuallyOption}
                className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                onPress={() => {
                  ref && !isFunction(ref) && ref.current?.close();
                  router.push({
                    pathname: '/item/new',
                    params: remote ? { packId, remote: '1' } : { packId },
                  });
                }}
              >
                <Icon name="plus" size={20} color={colors.foreground} />
                <Text className="text-center font-medium">{t('packs.addManually')}</Text>
                <View className="ml-auto">
                  <Icon name="chevron-right" size={20} color={colors.grey2} />
                </View>
              </TouchableOpacity>
              {remote ? null : (
                <TouchableOpacity
                  testID={testIds.items.scanPhotoOption}
                  className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                  onPress={handleAddFromPhoto}
                >
                  <Icon name="camera-outline" size={20} color={colors.foreground} />
                  <Text className="text-center font-medium">{t('packs.scanItemsFromPhoto')}</Text>
                  <View className="ml-auto">
                    <Icon name="chevron-right" size={20} color={colors.grey2} />
                  </View>
                </TouchableOpacity>
              )}
            </View>
          </SheetView>
        </Sheet>

        <CatalogBrowserModal
          visible={isCatalogModalVisible}
          onClose={() => setIsCatalogModalVisible(false)}
          onItemsSelected={handleCatalogItemsSelected}
        />
      </>
    );
  },
);

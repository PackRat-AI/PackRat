import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { isFunction } from '@packrat/guards';
import { useActionSheet } from '@packrat/ui/src/action-sheet';
import { Sheet, SheetView } from '@packrat/ui/src/bottom-sheet';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import * as Burnt from 'burnt';
import { appAlert } from 'expo-app/app/_layout';
import { Icon } from 'expo-app/components/Icon';
import { isAuthed } from 'expo-app/features/auth/store';
import { CatalogBrowserModal } from 'expo-app/features/catalog/components';
import { useRecentlyUsedCatalogItems } from 'expo-app/features/catalog/hooks/useRecentlyUsedCatalogItems';
import type { CatalogItem } from 'expo-app/features/catalog/types';
import { useImagePicker } from 'expo-app/features/packs';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { handlePermissionDenied } from 'expo-app/lib/permissions/permissionDeniedAlert';
import { testIds } from 'expo-app/lib/testIds';
import { router } from 'expo-router';
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBulkAddCatalogItems } from '../hooks';

interface AddPackTemplateItemActionsProps {
  packTemplateId: string;
}

export default React.forwardRef<BottomSheetModal, AddPackTemplateItemActionsProps>(
  function AddPackTemplateItemActions({ packTemplateId }, ref) {
    const [isCatalogModalVisible, setIsCatalogModalVisible] = React.useState(false);
    const { pickImage, takePhoto } = useImagePicker();
    const { showActionSheetWithOptions } = useActionSheet();
    const { colors } = useColorScheme();
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const gearEnabled = useFeatureFlag('enableGearInventory');

    const { addItemsToPackTemplate } = useBulkAddCatalogItems();
    const { trackRecentlyUsed } = useRecentlyUsedCatalogItems();

    const handleAddFromGear = () => {
      ref && !isFunction(ref) && ref.current?.close();
      if (!isAuthed.peek()) {
        return router.push({
          pathname: '/auth',
          params: {
            redirectTo: `/pack-templates/${packTemplateId}`,
            showSignInCopy: 'true',
          },
        });
      }
      router.push({ pathname: '/gear-inventory/pick', params: { packTemplateId } });
    };

    const handleAddFromCatalog = () => {
      if (!isAuthed.peek()) {
        return router.push({
          pathname: '/auth',
          params: {
            redirectTo: `/pack-templates/${packTemplateId}`,
            showSignInCopy: 'true',
          },
        });
      }
      setIsCatalogModalVisible(true);
      ref && !isFunction(ref) && ref.current?.close();
    };

    const handleAddFromPhoto = () => {
      ref && !isFunction(ref) && ref.current?.close();

      if (!isAuthed.peek()) {
        return router.push({
          pathname: '/auth',
          params: {
            redirectTo: `/pack-templates/${packTemplateId}`,
            showSignInCopy: 'true',
          },
        });
      }
      const options = [
        t('packTemplates.takePhoto'),
        t('packTemplates.chooseFromLibrary'),
        t('common.cancel'),
      ];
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
                const fileInfo = await takePhoto();
                if (fileInfo)
                  router.push({
                    pathname: '/pack-templates/items-scan',
                    params: { packTemplateId, ...fileInfo },
                  });
                break;
              }
              case 1: {
                // Choose from Library
                const fileInfo = await pickImage();
                if (fileInfo)
                  router.push({
                    pathname: '/pack-templates/items-scan',
                    params: { packTemplateId, ...fileInfo },
                  });
                break;
              }
              case cancelButtonIndex:
                // Canceled
                return;
            }
          } catch (err) {
            if (handlePermissionDenied(err)) return;
            Sentry.captureException(err, {
              tags: { feature: 'packTemplates', action: 'addItemFromImage' },
            });
            appAlert.current?.alert({
              title: t('packTemplates.error'),
              message: t('packTemplates.failedToProcessImage'),
              buttons: [{ text: t('common.ok'), style: 'default' }],
            });
          }
        },
      );
    };

    const handleCatalogItemsSelected = async (catalogItems: CatalogItem[]) => {
      trackRecentlyUsed(catalogItems);
      await addItemsToPackTemplate({ packTemplateId, catalogItems });
      const itemWord =
        catalogItems.length === 1 ? t('packTemplates.item') : t('packTemplates.items');
      Burnt.toast({
        title: t('packTemplates.addedItems', { count: catalogItems.length, itemWord }),
        preset: 'done',
      });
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
              {gearEnabled ? (
                <TouchableOpacity
                  testID={testIds.packTemplates.addFromGearOption}
                  className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                  onPress={handleAddFromGear}
                >
                  <Icon name="bag-personal-outline" size={20} color={colors.foreground} />
                  <Text className="text-center font-medium">
                    {t('packTemplates.addFromGearInventory')}
                  </Text>
                  <View className="ml-auto">
                    <Icon name="chevron-right" size={20} color={colors.grey2} />
                  </View>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                onPress={() => {
                  ref && !isFunction(ref) && ref.current?.close();
                  router.push({
                    pathname: '/templateItem/new',
                    params: { packTemplateId },
                  });
                }}
              >
                <Icon name="plus" size={20} color={colors.foreground} />
                <Text className="text-center font-medium">{t('packTemplates.addManually')}</Text>
                <View className="ml-auto">
                  <Icon name="chevron-right" size={20} color={colors.grey2} />
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                onPress={handleAddFromPhoto}
              >
                <Icon name="camera-outline" size={20} color={colors.foreground} />
                <Text className="text-center font-medium">
                  {t('packTemplates.scanItemsFromPhoto')}
                </Text>
                <View className="ml-auto">
                  <Icon name="chevron-right" size={20} color={colors.grey2} />
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-row gap-2 items-center rounded-lg border border-border bg-card p-4"
                onPress={handleAddFromCatalog}
              >
                <Icon name="cart-outline" size={20} color={colors.foreground} />
                <Text className="text-center font-medium">{t('packTemplates.addFromCatalog')}</Text>
                <View className="ml-auto">
                  <Icon name="chevron-right" size={20} color={colors.grey2} />
                </View>
              </TouchableOpacity>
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

import { use$ } from '@legendapp/state/react';
import { useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { useQueryClient } from '@tanstack/react-query';
import { appAlert } from 'expo-app/app/_layout';
import { Icon } from 'expo-app/components/Icon';
import { userStore } from 'expo-app/features/auth/store/user';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { t } from 'expo-app/lib/i18n';
import { testIds } from 'expo-app/lib/testIds';
import { useNavigation, useRouter } from 'expo-router';
import { Platform, View } from 'react-native';
import AddPackItemActions from '../components/AddPackItemActions';
import { useDeletePack, usePackOwnershipCheck } from '../hooks';
import { useDuplicatePackAction } from '../hooks/useDuplicatePackAction';
import { isOwnSeededPack } from './seededOwnCopy';

/**
 * Header action on someone else's pack: copy it into My Packs, then show the copy in place of the
 * original.
 */
function DuplicatePackHeaderAction({ id }: { id: string }) {
  const router = useRouter();
  const navigation = useNavigation();
  const { colors } = useColorScheme();
  const { canDuplicate, isDuplicating, duplicate } = useDuplicatePackAction({
    onDuplicated: (newPackId) => {
      // If the user left this pack while the copy was made, replacing would swap out whatever
      // screen they are on now. The copy still appears in My Packs.
      if (!navigation.isFocused()) return;
      router.replace({ pathname: '/pack/[id]', params: { id: newPackId } });
    },
  });

  if (!canDuplicate) return null;

  return (
    <Button
      testID={testIds.packs.duplicateBtn}
      accessibilityLabel={t('packs.duplicate')}
      variant="plain"
      size="icon"
      disabled={isDuplicating}
      onPress={() => void duplicate(id)}
    >
      {isDuplicating ? (
        <ActivityIndicator size="small" color={colors.grey2} />
      ) : (
        <Icon
          name="content-copy"
          materialIcon={{ type: 'MaterialIcons', name: 'content-copy' }}
          color={colors.grey2}
        />
      )}
    </Button>
  );
}

export function getPackDetailOptions(id: string) {
  return {
    title: t('packs.packDetails'),
    headerRight: () => {
      const router = useRouter();
      const addItemActionsRef = useSheetRef();
      const { colors } = useColorScheme();

      const deletePack = useDeletePack();

      const queryClient = useQueryClient();
      const userId = use$(() => userStore.get()?.id);
      const isInStore = usePackOwnershipCheck(id as string);
      // A fresh copy is seeded into the `['pack', id]` query before the store pulls it down.
      const isOwner =
        isInStore || isOwnSeededPack({ pack: queryClient.getQueryData(['pack', id]), userId });

      if (!isOwner) return <DuplicatePackHeaderAction id={id} />;

      const deleteAndNavigate = () => {
        deletePack(id);
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/packs');
        }
      };

      const confirmDelete = () => {
        if (Platform.OS === 'web') {
          if (globalThis.confirm(t('packs.deletePackConfirm'))) {
            deleteAndNavigate();
          }
          return;
        }

        appAlert.current?.alert({
          title: t('packs.deletePack'),
          message: t('packs.deletePackConfirm'),
          buttons: [
            {
              text: t('common.cancel'),
              style: 'cancel',
            },
            {
              text: t('common.delete'),
              style: 'destructive',
              onPress: deleteAndNavigate,
            },
          ],
        });
      };

      return (
        <View className="flex-row items-center gap-2">
          <Button
            testID={testIds.packs.deleteBtn}
            variant="plain"
            size="icon"
            onPress={confirmDelete}
          >
            <Icon name="trash-can-outline" color={colors.grey2} />
          </Button>
          <Button
            testID={testIds.packs.editBtn}
            variant="plain"
            size="icon"
            onPress={() => router.push({ pathname: '/pack/[id]/edit', params: { id } })}
          >
            <Icon name="pencil-box-outline" color={colors.grey2} />
          </Button>
          <Button variant="plain" size="icon" onPress={() => addItemActionsRef.current?.present()}>
            <Icon name="plus" color={colors.grey2} />
          </Button>
          <AddPackItemActions ref={addItemActionsRef} packId={id} />
        </View>
      );
    },
  };
}

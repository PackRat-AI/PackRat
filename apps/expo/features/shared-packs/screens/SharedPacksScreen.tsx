import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { showAlert } from '@packrat/ui/src/alert-host';
import { useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { EmptyState, SectionHeader } from 'expo-app/components/md3';
import {
  PackPickerSheet,
  type PickedPack,
} from 'expo-app/features/packs/components/PackPickerSheet';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { usePendingSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { InviteCard } from '../components/InviteCard';
import { MembersSheet } from '../components/MembersSheet';
import { SharedPackCard } from '../components/SharedPackCard';
import { SharedPacksSkeleton } from '../components/SharedPacksSkeleton';
import { useAnswerPackInvite, useMyPackInvites, useSharedPacksList } from '../hooks/useSharedPacks';
import type {
  MyPackInvite,
  SharedPackCard as SharedPackCardData,
  SharedPacksScope,
} from '../types';
import { isEarlyAccessError, sharedPackErrorKey } from '../utils/errors';

const SCOPES = Object.freeze(['with-me', 'by-me'] as const satisfies readonly SharedPacksScope[]);

/**
 * Every pack with members, under a Shared with me / Shared by me switch, most recently changed
 * first. Invites waiting for me sit at the top of Shared with me. See docs/features/shared-packs.md.
 */
export function SharedPacksScreen() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const router = useRouter();
  const [scope, setScope] = useState<SharedPacksScope>('with-me');
  const list = useSharedPacksList(scope);
  const invites = useMyPackInvites();
  const { accept, decline } = useAnswerPackInvite();
  const [accepting, setAccepting] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const snackbarRef = useRef<SnackbarHandle>(null);
  // "You left …" from a pack this screen opened.
  usePendingSnackbar({ scope: 'shared-packs', ref: snackbarRef });

  const pickerRef = useRef<BottomSheetModal>(null);
  const membersRef = useSheetRef();
  const [sharing, setSharing] = useState<PickedPack | null>(null);

  const showError = (error: unknown) =>
    showAlert({ title: t('sharedPacks.errors.title'), message: t(sharedPackErrorKey(error)) });

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([list.refetch(), scope === 'with-me' ? invites.refetch() : null]);
    } finally {
      setRefreshing(false);
    }
  };

  const openPack = (pack: SharedPackCardData) =>
    router.push({ pathname: '/pack/[id]', params: { id: pack.id } });

  // Accepting opens the pack, which only works once the server has added me, so its card waits.
  const acceptInvite = (invite: MyPackInvite) => {
    setAccepting(invite.id);
    accept.mutate(invite.id, {
      onSuccess: ({ packId }) => router.push({ pathname: '/pack/[id]', params: { id: packId } }),
      onError: showError,
      onSettled: () => setAccepting(null),
    });
  };

  // Declining removes the card at once and puts it back if the server refuses.
  const declineInvite = (invite: MyPackInvite) => {
    decline.mutate(invite.id, { onError: showError });
  };

  const startSharing = () => pickerRef.current?.present();

  const pickedPack = (pack: PickedPack) => {
    pickerRef.current?.dismiss();
    setSharing(pack);
    membersRef.current?.present();
  };

  const pendingInvites = scope === 'with-me' ? (invites.data ?? []) : [];
  const packs = list.data ?? [];

  const header = (
    <View>
      <View className="px-4 pb-2 pt-2">
        <SegmentedControl
          values={[t('sharedPacks.withMe'), t('sharedPacks.byMe')]}
          selectedIndex={SCOPES.indexOf(scope)}
          onIndexChange={(index) => setScope(SCOPES[index] ?? 'with-me')}
          testID={testIds.sharedPacks.scopeControl}
        />
      </View>
      {pendingInvites.length > 0 ? (
        <View>
          <SectionHeader title={t('sharedPacks.invitesHeader')} className="pt-2" />
          <View className="px-4">
            {pendingInvites.map((invite) => (
              <InviteCard
                key={invite.id}
                invite={invite}
                busy={accepting === invite.id}
                onAccept={acceptInvite}
                onDecline={declineInvite}
              />
            ))}
          </View>
          {packs.length > 0 ? <SectionHeader title={t('sharedPacks.title')} /> : null}
        </View>
      ) : null}
    </View>
  );

  const renderEmpty = () => {
    if (list.isPending) return <SharedPacksSkeleton />;
    if (list.isError && isEarlyAccessError(list.error)) {
      return (
        <View testID={testIds.sharedPacks.earlyAccessState} className="flex-1">
          <EmptyState
            icon="star-four-points-outline"
            title={t('sharedPacks.earlyAccessTitle')}
            body={t('sharedPacks.earlyAccessBody')}
            action={
              <Button
                variant="filled"
                onPress={() =>
                  router.push({ pathname: '/paywall', params: { featureKey: 'shared-packs' } })
                }
              >
                <Text>{t('sharedPacks.seePro')}</Text>
              </Button>
            }
          />
        </View>
      );
    }
    if (list.isError) {
      return (
        <View testID={testIds.sharedPacks.errorState} className="flex-1">
          <EmptyState
            tone="error"
            icon="cloud-alert-outline"
            title={t('sharedPacks.loadErrorTitle')}
            body={t('sharedPacks.loadErrorBody')}
            action={
              <Button
                variant="outlined"
                onPress={() => void list.refetch()}
                testID={testIds.sharedPacks.retryBtn}
              >
                <Icon name="refresh" size={18} />
                <Text>{t('sharedPacks.tryAgain')}</Text>
              </Button>
            }
          />
        </View>
      );
    }
    // Invites alone are enough to fill Shared with me.
    if (pendingInvites.length > 0) return null;
    return (
      <View testID={testIds.sharedPacks.emptyState} className="flex-1">
        <EmptyState
          icon="account-multiple-outline"
          title={
            scope === 'with-me'
              ? t('sharedPacks.emptyWithMeTitle')
              : t('sharedPacks.emptyByMeTitle')
          }
          body={
            scope === 'with-me' ? t('sharedPacks.emptyWithMeBody') : t('sharedPacks.emptyByMeBody')
          }
          action={
            <Button
              variant="filled"
              onPress={startSharing}
              testID={testIds.sharedPacks.shareAPackBtn}
            >
              <Icon name="account-plus-outline" size={18} />
              <Text>{t('sharedPacks.shareAPack')}</Text>
            </Button>
          }
        />
      </View>
    );
  };

  return (
    <View className="flex-1 bg-background" testID={testIds.sharedPacks.screen}>
      <Stack.Screen
        options={{
          title: t('sharedPacks.title'),
          headerRight: () => (
            <Button
              variant="plain"
              size="icon"
              onPress={startSharing}
              accessibilityLabel={t('sharedPacks.shareAPack')}
            >
              <Icon name="account-plus-outline" color={colors.grey2} />
            </Button>
          ),
        }}
      />
      <FlatList
        testID={testIds.sharedPacks.list}
        data={list.isSuccess ? packs : []}
        keyExtractor={(pack) => pack.id}
        renderItem={({ item }) => (
          <View className="px-4">
            <SharedPackCard pack={item} onPress={openPack} />
          </View>
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            colors={[colors.primary]}
            progressBackgroundColor={colors.card}
          />
        }
      />
      <PackPickerSheet
        ref={pickerRef}
        title={t('sharedPacks.pickPackTitle')}
        allowCreate={false}
        onSelect={pickedPack}
      />
      <Snackbar ref={snackbarRef} testID={testIds.sharedPacks.snackbar} />
      <MembersSheet
        sheetRef={membersRef}
        packId={sharing?.id ?? null}
        packName={sharing?.name ?? ''}
      />
    </View>
  );
}

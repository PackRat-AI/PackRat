import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { format } from 'date-fns';
import { Icon } from 'expo-app/components/Icon';
import {
  PackPickerSheet,
  type PickedPack,
} from 'expo-app/features/packs/components/PackPickerSheet';
import { useDetailedPacks } from 'expo-app/features/packs/hooks/useDetailedPacks';
import {
  ExtendedFab,
  FAB_CLEARANCE,
  StatsRow,
} from 'expo-app/features/trip-stats/components/StatsParts';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { queueSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GearImage } from '../components/GearImage';
import { useAddGearToPack } from '../hooks/useAddGearToPack';
import { useGearItem, useGearMutations } from '../hooks/useGear';
import { formatPrice, useFormatGrams } from '../lib/format';
import { gearRowGrams } from '../utils/gearInventory';
import { MessageState } from './GearInventoryScreen';

export function GearItemDetailScreen() {
  const appBarScroll = useTopAppBarScroll();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();
  const { data: item, isLoading } = useGearItem(id);
  const mutations = useGearMutations();
  const { addGearToPack, undoAdd } = useAddGearToPack();
  const packs = useDetailedPacks();
  const snackbarRef = useRef<SnackbarHandle>(null);
  const packSheetRef = useRef<BottomSheetModal>(null);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }

  if (!item) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
        <Stack.Screen options={{ title: '' }} />
        <MessageState
          icon="bag-personal-off-outline"
          title={t('gear.detail.notFoundTitle')}
          body={t('gear.detail.notFoundBody')}
        />
      </SafeAreaView>
    );
  }

  const itemPacks = packs.filter((pack) => item.packIds.includes(pack.id));
  const retired = item.status === 'retired';

  const fail = ({ action, error }: { action: string; error: unknown }) => {
    Sentry.captureException(error, { tags: { feature: 'gearInventory', action } });
    void snackbarRef.current?.show({ message: t('gear.actionFailed') });
  };

  const toggleRetired = async () => {
    const status = retired ? 'active' : 'retired';
    // The cache changes at once; the banner does not wait on the network.
    mutations
      .update({ id: item.id, body: { status } })
      .catch((error) => fail({ action: 'status', error }));
    const result = await snackbarRef.current?.show({
      message: t(retired ? 'gear.restoredDone' : 'gear.retiredDone', { count: 1, name: item.name }),
      actionLabel: t('gear.undo'),
    });
    if (result === 'actionPerformed') {
      await mutations.update({ id: item.id, body: { status: item.status } }).catch((error) => {
        fail({ action: 'undoStatus', error });
      });
    }
  };

  const remove = async () => {
    const snapshot = item;
    queueSnackbar({
      scope: 'gear',
      message: t('gear.deleted', { count: 1, name: snapshot.name }),
      actionLabel: t('gear.undo'),
      onAction: () => mutations.restore([snapshot]),
      failureMessage: t('gear.actionFailed'),
    });
    router.back();
    mutations.remove([snapshot.id]).catch((error) => {
      Sentry.captureException(error, { tags: { feature: 'gearInventory', action: 'delete' } });
    });
  };

  const addToPack = async (pack: PickedPack) => {
    packSheetRef.current?.dismiss();
    const ids = addGearToPack({ gear: [item], packId: pack.id });
    if (ids.length === 0) {
      void snackbarRef.current?.show({ message: t('gear.alreadyInPack', { pack: pack.name }) });
      return;
    }
    const result = await snackbarRef.current?.show({
      message: t('gear.addedToPack', { count: 1, pack: pack.name }),
      actionLabel: t('gear.undo'),
    });
    if (result === 'actionPerformed')
      await undoAdd(ids).catch((error) => fail({ action: 'undoAdd', error }));
  };

  const facts: { icon: string; label: string; value: string }[] = [
    {
      icon: 'tag-outline',
      label: t('gear.detail.category'),
      value: item.category ?? t('gear.uncategorized'),
    },
    ...(item.brand ? [{ icon: 'domain', label: t('gear.detail.brand'), value: item.brand }] : []),
    {
      icon: 'weight',
      label: t('gear.detail.weight'),
      // One unit's weight; the quantity has its own row.
      value: formatGrams(gearRowGrams({ ...item, quantity: 1 })),
    },
    { icon: 'counter', label: t('gear.detail.quantity'), value: String(item.quantity) },
    ...(item.purchasePrice != null
      ? [
          {
            icon: 'cash',
            label: t('gear.detail.purchasePrice'),
            value: formatPrice({ value: item.purchasePrice }),
          },
        ]
      : []),
    ...(item.purchaseDate
      ? [
          {
            icon: 'calendar-blank-outline',
            label: t('gear.detail.purchaseDate'),
            value: format(new Date(item.purchaseDate), 'PP'),
          },
        ]
      : []),
    {
      icon: retired ? 'archive-outline' : 'check-circle-outline',
      label: t('gear.detail.status'),
      value: retired ? t('gear.retired') : t('gear.detail.active'),
    },
  ];

  return (
    <SafeAreaView
      className="flex-1 bg-background"
      edges={['bottom']}
      testID={testIds.gear.detailScreen}
    >
      <Stack.Screen
        options={{
          title: item.name,
          headerRight: () => (
            <View className="flex-row items-center">
              <Pressable
                className="p-3"
                accessibilityRole="button"
                accessibilityLabel={t('gear.edit')}
                android_ripple={{ borderless: true, color: colors.grey5 }}
                testID={testIds.gear.detailEdit}
                onPress={() =>
                  router.push({ pathname: '/gear-inventory/form', params: { id: item.id } })
                }
              >
                <Icon name="pencil-outline" size={24} color={colors.foreground} />
              </Pressable>
              <DropdownMenu
                items={[
                  createDropdownItem({ actionKey: 'duplicate', title: t('gear.duplicate') }),
                  createDropdownItem({
                    actionKey: 'retire',
                    title: retired ? t('gear.restore') : t('gear.retire'),
                  }),
                  createDropdownItem({
                    actionKey: 'delete',
                    title: t('gear.delete'),
                    destructive: true,
                  }),
                ]}
                onItemPress={(menuItem) => {
                  if (menuItem.actionKey === 'duplicate')
                    router.push({
                      pathname: '/gear-inventory/form',
                      params: { duplicateOf: item.id },
                    });
                  else if (menuItem.actionKey === 'retire') void toggleRetired();
                  else if (menuItem.actionKey === 'delete') void remove();
                }}
                testID={testIds.gear.detailMenu}
              >
                <View
                  className="p-3"
                  accessibilityRole="button"
                  accessibilityLabel={t('gear.moreActions')}
                >
                  <Icon name="dots-vertical" size={24} color={colors.foreground} />
                </View>
              </DropdownMenu>
            </View>
          ),
        }}
      />
      <ScrollView {...appBarScroll} contentContainerClassName="pb-28">
        {item.image ? (
          <GearImage
            image={item.image}
            userId={item.userId}
            className="h-64 w-full"
            resizeMode="contain"
          />
        ) : null}
        <View className="gap-1 px-4 pb-2 pt-4">
          {item.brand ? (
            <Text variant="subhead" className="text-muted-foreground">
              {item.brand}
            </Text>
          ) : null}
          <Text variant="title2" className="font-semibold">
            {item.name}
          </Text>
          <Text variant="body" className="text-muted-foreground">
            {[
              formatGrams(gearRowGrams(item)),
              item.quantity > 1 ? t('gear.quantity', { count: item.quantity }) : null,
              retired ? t('gear.retiredBadge') : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>

        <SectionTitle>{t('gear.detail.details')}</SectionTitle>
        {facts.map((fact) => (
          <StatsRow key={fact.label} icon={fact.icon} title={fact.value} subtitle={fact.label} />
        ))}

        {item.notes ? (
          <>
            <SectionTitle>{t('gear.detail.notes')}</SectionTitle>
            <Text variant="body" className="px-4">
              {item.notes}
            </Text>
          </>
        ) : null}

        <SectionTitle>{t('gear.detail.packs')}</SectionTitle>
        {itemPacks.length === 0 ? (
          <Text variant="body" className="px-4 text-muted-foreground">
            {t('gear.detail.notInPacks')}
          </Text>
        ) : (
          itemPacks.map((pack) => (
            <StatsRow
              key={pack.id}
              icon="bag-personal-outline"
              title={pack.name}
              subtitle={t('packPicker.meta', {
                count: pack.items.length,
                weight: formatGrams(pack.totalWeight),
              })}
              onPress={() => router.push({ pathname: '/pack/[id]', params: { id: pack.id } })}
              testID={testIds.gear.detailPack(pack.id)}
            />
          ))
        )}

        {item.catalogItemId != null ? (
          <View className="pt-4">
            <StatsRow
              icon="storefront-outline"
              title={t('gear.detail.viewInCatalog')}
              onPress={() =>
                router.push({
                  pathname: '/catalog/[id]',
                  params: { id: String(item.catalogItemId) },
                })
              }
              testID={testIds.gear.detailCatalog}
            />
          </View>
        ) : null}
      </ScrollView>
      {!retired ? (
        <ExtendedFab
          icon="bag-personal-plus-outline"
          label={t('gear.addToPack')}
          onPress={() => packSheetRef.current?.present()}
          testID={testIds.gear.detailAddToPack}
        />
      ) : null}
      <PackPickerSheet
        ref={packSheetRef}
        checkedPackIds={new Set(item.packIds)}
        onSelect={(pack) => void addToPack(pack)}
      />
      <Snackbar ref={snackbarRef} testID={testIds.gear.snackbar} bottomOffset={FAB_CLEARANCE} />
    </SafeAreaView>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text
      variant="subhead"
      className="px-4 pb-1 pt-6 font-medium text-primary"
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

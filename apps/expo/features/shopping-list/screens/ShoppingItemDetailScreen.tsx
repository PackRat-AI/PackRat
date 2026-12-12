import { use$ } from '@legendapp/state/react';
import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import { normalize } from '@packrat/units';
import * as Sentry from '@sentry/react-native';
import { format } from 'date-fns';
import { Icon } from 'expo-app/components/Icon';
import { CatalogItemImage } from 'expo-app/features/catalog/components/CatalogItemImage';
import { useCatalogItemDetails } from 'expo-app/features/catalog/hooks';
import { formatPrice, useFormatGrams } from 'expo-app/features/gear/lib/format';
import { MessageState } from 'expo-app/features/gear/screens/GearInventoryScreen';
import { packsStore } from 'expo-app/features/packs/store';
import { StatsRow } from 'expo-app/features/trip-stats/components/StatsParts';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { queueSnackbar } from 'expo-app/lib/pendingSnackbar';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShoppingItem, useShoppingListMutations } from '../hooks/useShoppingList';
import { rowCost } from '../utils/shoppingList';

export function ShoppingItemDetailScreen() {
  const appBarScroll = useTopAppBarScroll();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useColorScheme();
  const insets = useSafeAreaInsets();
  const formatGrams = useFormatGrams();
  const gearEnabled = useFeatureFlag('enableGearInventory');
  const { data: item, isLoading } = useShoppingItem(id);
  const mutations = useShoppingListMutations();
  const { data: catalogItem } = useCatalogItemDetails(
    item?.catalogItemId != null ? String(item.catalogItemId) : '',
  );
  const packName = use$(() => (item?.packId ? packsStore[item.packId]?.name.get() : undefined));
  const snackbarRef = useRef<SnackbarHandle>(null);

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
          icon="cart-off"
          title={t('shoppingList.detail.notFoundTitle')}
          body={t('shoppingList.detail.notFoundBody')}
        />
      </SafeAreaView>
    );
  }

  const purchased = !!item.purchasedAt;
  const cost = rowCost(item);

  const failed = ({ action, error }: { action: string; error: unknown }) => {
    Sentry.captureException(error, { tags: { feature: 'shoppingList', action } });
    void snackbarRef.current?.show({ message: t('shoppingList.actionFailed') });
  };

  const togglePurchased = async () => {
    mutations
      .setPurchased({ id: item.id, purchased: !purchased })
      .catch((error) => failed({ action: 'setPurchased', error }));
    if (purchased) return;
    const result = await snackbarRef.current?.show({
      message: t(gearEnabled ? 'shoppingList.purchasedDone' : 'shoppingList.purchasedDoneNoGear', {
        name: item.name,
      }),
      actionLabel: t('shoppingList.undo'),
    });
    if (result === 'actionPerformed') {
      await mutations
        .setPurchased({ id: item.id, purchased: false })
        .catch((error) => failed({ action: 'undoPurchase', error }));
    }
  };

  const remove = async () => {
    const snapshot = item;
    queueSnackbar({
      scope: 'shoppingList',
      message: t('shoppingList.deleted', { name: snapshot.name }),
      actionLabel: t('shoppingList.undo'),
      onAction: () => mutations.restore([snapshot]),
      failureMessage: t('shoppingList.actionFailed'),
    });
    router.back();
    mutations.remove([snapshot.id]).catch((error) => {
      Sentry.captureException(error, { tags: { feature: 'shoppingList', action: 'delete' } });
    });
  };

  const facts = [
    cost != null
      ? {
          icon: 'cash',
          label: t('shoppingList.detail.estimatedPrice'),
          value: formatPrice({ value: cost }),
        }
      : null,
    { icon: 'counter', label: t('shoppingList.detail.quantity'), value: String(item.quantity) },
    item.category
      ? { icon: 'tag-outline', label: t('shoppingList.detail.category'), value: item.category }
      : null,
    item.brand
      ? { icon: 'domain', label: t('shoppingList.detail.brand'), value: item.brand }
      : null,
    item.weight != null && item.weightUnit
      ? {
          icon: 'weight',
          label: t('shoppingList.detail.weight'),
          value: formatGrams(normalize({ weight: item.weight, unit: item.weightUnit })),
        }
      : null,
  ].filter((fact) => fact !== null);

  const retailerUrl = catalogItem?.productUrl;

  return (
    <SafeAreaView
      className="flex-1 bg-background"
      edges={[]}
      testID={testIds.shoppingList.detailScreen}
    >
      <Stack.Screen
        options={{
          title: item.name,
          headerRight: () => (
            <DropdownMenu
              items={[
                createDropdownItem({ actionKey: 'edit', title: t('shoppingList.edit') }),
                createDropdownItem({
                  actionKey: 'delete',
                  title: t('shoppingList.delete'),
                  destructive: true,
                }),
              ]}
              onItemPress={(menuItem) => {
                if (menuItem.actionKey === 'edit')
                  router.push({ pathname: '/shopping-list/form', params: { id: item.id } });
                else if (menuItem.actionKey === 'delete') void remove();
              }}
              testID={testIds.shoppingList.detailMenu}
            >
              <View
                className="p-3"
                accessibilityRole="button"
                accessibilityLabel={t('shoppingList.moreActions')}
              >
                <Icon name="dots-vertical" size={24} color={colors.foreground} />
              </View>
            </DropdownMenu>
          ),
        }}
      />
      <ScrollView {...appBarScroll} contentContainerClassName="pb-8">
        {item.image ? (
          <CatalogItemImage imageUrl={item.image} resizeMode="contain" className="h-56 w-full" />
        ) : null}
        <View className="gap-1 px-4 pb-2 pt-4">
          <Text variant="title2" className="font-semibold">
            {item.name}
          </Text>
          {purchased && item.purchasedAt ? (
            <Text variant="body" className="text-primary">
              {t('shoppingList.detail.purchasedOn', {
                date: format(new Date(item.purchasedAt), 'PP'),
              })}
            </Text>
          ) : null}
        </View>

        {facts.map((fact) => (
          <StatsRow key={fact.label} icon={fact.icon} title={fact.value} subtitle={fact.label} />
        ))}

        {item.packId ? (
          <StatsRow
            icon="bag-personal-outline"
            title={packName ?? t('shoppingList.detail.forPack')}
            subtitle={t('shoppingList.detail.forPack')}
            onPress={() =>
              router.push({ pathname: '/pack/[id]', params: { id: item.packId ?? '' } })
            }
            testID={testIds.shoppingList.detailPack}
          />
        ) : null}

        {item.notes ? (
          <>
            <SectionTitle>{t('shoppingList.detail.notes')}</SectionTitle>
            <Text variant="body" className="px-4">
              {item.notes}
            </Text>
          </>
        ) : null}

        {retailerUrl ? (
          <>
            <SectionTitle>{t('shoppingList.detail.whereToBuy')}</SectionTitle>
            <StatsRow
              icon="storefront-outline"
              title={catalogItem?.seller || catalogItem?.brand || t('catalog.sellerFallback')}
              subtitle={
                catalogItem?.price != null
                  ? formatPrice({ value: catalogItem.price, currencyCode: catalogItem.currency })
                  : undefined
              }
              trailing={<Icon name="open-in-new" size={20} color={colors.grey} />}
              onPress={() => void Linking.openURL(retailerUrl)}
              testID={testIds.shoppingList.detailRetailer}
            />
          </>
        ) : null}

        <View className="pt-4">
          {item.catalogItemId != null ? (
            <StatsRow
              icon="tag-search-outline"
              title={t('shoppingList.detail.viewInCatalog')}
              onPress={() =>
                router.push({
                  pathname: '/catalog/[id]',
                  params: { id: String(item.catalogItemId) },
                })
              }
              testID={testIds.shoppingList.detailCatalog}
            />
          ) : null}
          {purchased && item.gearItemId && gearEnabled ? (
            <StatsRow
              icon="bag-personal-outline"
              title={t('shoppingList.detail.openGear')}
              onPress={() =>
                router.push({
                  pathname: '/gear-inventory/[id]',
                  params: { id: item.gearItemId ?? '' },
                })
              }
            />
          ) : null}
        </View>
      </ScrollView>
      <View
        className="border-t border-border px-4 pt-3"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        <Button
          variant={purchased ? 'outlined' : 'filled'}
          icon={purchased ? 'undo' : 'check'}
          onPress={() => void togglePurchased()}
          testID={testIds.shoppingList.detailPurchase}
        >
          <Text>
            {purchased
              ? t('shoppingList.detail.markNotPurchased')
              : t('shoppingList.detail.markPurchased')}
          </Text>
        </Button>
      </View>
      <Snackbar ref={snackbarRef} testID={testIds.shoppingList.snackbar} bottomOffset={72} />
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

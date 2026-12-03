import { ListItem } from '@packrat/ui/src/list';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useShoppingList } from 'expo-app/features/shopping-list/hooks/useShoppingList';
import { toBuyCount } from 'expo-app/features/shopping-list/utils/shoppingList';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';
import { Platform, View } from 'react-native';

export function ShoppingListTile() {
  const { t } = useTranslation();
  const router = useRouter();
  const { data } = useShoppingList();
  const count = toBuyCount(data);

  return (
    <ListItem
      className="ios:pl-0 pl-2"
      titleClassName="text-lg"
      leftView={
        <View className="px-3">
          <View className="h-6 w-6 items-center justify-center rounded-md bg-gray-600">
            <Icon name="cart-outline" size={15} color="white" />
          </View>
        </View>
      }
      rightView={
        <View className="flex-1 flex-row items-center justify-center gap-2 px-4">
          {count > 0 ? (
            <View className="h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5">
              <Text variant="footnote" className="font-bold leading-4 text-primary-foreground">
                {count}
              </Text>
            </View>
          ) : null}
          <ChevronRight />
        </View>
      }
      item={{
        title: t('packs.shoppingList'),
      }}
      onPress={() => router.push('/shopping-list')}
      target="Cell"
      index={0}
      removeSeparator={Platform.OS === 'ios'}
    />
  );
}

function ChevronRight() {
  const { colors } = useColorScheme();
  return <Icon name="chevron-right" size={17} color={colors.grey} />;
}

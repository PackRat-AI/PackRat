import { ListItem } from '@packrat/ui/src/list';
import { Text } from '@packrat/ui/src/text';
import { Icon, type MaterialIconName } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { Platform, View } from 'react-native';

type HomeRowProps = {
  title: string;
  status?: string;
  icon: MaterialIconName;
  /** Tailwind background class for the icon tile, e.g. `bg-blue-500`. */
  iconClassName: string;
  onPress: () => void;
  testID?: string;
};

/** A Home navigation row in the same shape as the feature tiles: icon tile, title, status, chevron. */
export function HomeRow({ title, status, icon, iconClassName, onPress, testID }: HomeRowProps) {
  const { colors } = useColorScheme();
  return (
    <ListItem
      className="ios:pl-0 pl-2"
      titleClassName="text-lg"
      testID={testID}
      leftView={
        <View className="px-3">
          <View className={`h-6 w-6 items-center justify-center rounded-md ${iconClassName}`}>
            <Icon name={icon} size={15} color="white" />
          </View>
        </View>
      }
      rightView={
        <View className="flex-1 flex-row items-center justify-center gap-2 px-4">
          {status ? (
            <Text variant="callout" className="ios:px-0 px-2 text-muted-foreground">
              {status}
            </Text>
          ) : null}
          <Icon name="chevron-right" size={17} color={colors.grey} />
        </View>
      }
      item={{ title }}
      onPress={onPress}
      target="Cell"
      index={0}
      removeSeparator={Platform.OS === 'ios'}
    />
  );
}

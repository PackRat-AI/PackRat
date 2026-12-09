import { ListItem } from '@packrat/ui/src/list';
import { Icon, type MaterialIconName } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

type HomeRowProps = {
  title: string;
  /** One short line under the title: a live count or what the feature is for. */
  subtitle?: string;
  /** A Material icon name for the icon tile. */
  icon?: MaterialIconName;
  /** A ready-made glyph instead of `icon`, for icons that change (weather) or use another set. */
  iconElement?: ReactNode;
  /** Tailwind background class for the icon tile, e.g. `bg-blue-500`. */
  iconClassName: string;
  /** Shows a red dot on the icon tile, for something new the user has not opened yet. */
  iconDot?: boolean;
  /** A small marker beside the chevron, such as an unseen-alert dot. */
  accessory?: ReactNode;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
};

/**
 * Every Home row: icon tile, a one-line title, a one-line subtitle under it, and a chevron. Titles
 * and subtitles never wrap, and nothing but the chevron sits on the right, so the title keeps the
 * full width of the row.
 */
export function HomeRow({
  title,
  subtitle,
  icon,
  iconElement,
  iconClassName,
  iconDot,
  accessory,
  onPress,
  testID,
  accessibilityLabel,
}: HomeRowProps) {
  const { colors } = useColorScheme();
  return (
    // The full-width hairline under every row, icon included; HomeSectionList hides the last one.
    <View className="border-border" style={styles.divider}>
      <ListItem
        // Transparent with no top border: the group draws the surface, the wrapper draws the divider.
        className="ios:pl-0 border-t-0 bg-transparent pl-2"
        titleClassName="text-lg"
        textNumberOfLines={1}
        subTitleNumberOfLines={1}
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        leftView={
          <View className="px-3">
            <View className="relative">
              <View className={`h-8 w-8 items-center justify-center rounded-lg ${iconClassName}`}>
                {iconElement ?? (icon ? <Icon name={icon} size={18} color="white" /> : null)}
              </View>
              {iconDot ? (
                <View className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-background bg-red-500" />
              ) : null}
            </View>
          </View>
        }
        rightView={
          <View className="flex-row items-center gap-2 pl-2 pr-4">
            {accessory}
            <Icon name="chevron-right" size={17} color={colors.grey} />
          </View>
        }
        item={{ title, subTitle: subtitle }}
        onPress={onPress}
        target="Cell"
        index={0}
        removeSeparator
      />
    </View>
  );
}

const styles = StyleSheet.create({
  divider: { borderBottomWidth: StyleSheet.hairlineWidth },
});

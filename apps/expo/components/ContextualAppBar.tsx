import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface ContextualAction {
  key: string;
  icon: string;
  label: string;
  onPress: () => void;
  testID: string;
}

/**
 * Material 3 contextual top app bar for a multi-selection: close, the count, and actions on the
 * selection. The system back gesture clears the selection instead of leaving the screen.
 */
export function ContextualAppBar({
  title,
  onClose,
  closeLabel,
  closeTestID,
  actions,
  trailing,
}: {
  title: string;
  onClose: () => void;
  closeLabel: string;
  closeTestID: string;
  actions: readonly ContextualAction[];
  /** Extra trailing content, such as an overflow menu. */
  trailing?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useColorScheme();

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  return (
    <View style={{ paddingTop: insets.top, backgroundColor: colors.card }}>
      <View className="h-16 flex-row items-center gap-1 px-1">
        <Pressable
          onPress={onClose}
          className="p-3"
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          android_ripple={{ borderless: true, color: colors.grey5 }}
          testID={closeTestID}
        >
          <Icon name="close" size={24} color={colors.foreground} />
        </Pressable>
        <Text
          variant="title3"
          className="flex-1"
          numberOfLines={1}
          accessibilityLiveRegion="polite"
        >
          {title}
        </Text>
        {actions.map((action) => (
          <Pressable
            key={action.key}
            onPress={action.onPress}
            className="p-3"
            accessibilityRole="button"
            accessibilityLabel={action.label}
            android_ripple={{ borderless: true, color: colors.grey5 }}
            testID={action.testID}
          >
            <Icon name={action.icon} size={24} color={colors.foreground} />
          </Pressable>
        ))}
        {trailing}
      </View>
    </View>
  );
}

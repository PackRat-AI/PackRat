import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { clampQuantity } from 'expo-app/features/catalog/utils/addToPack';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

/**
 * A labelled quantity row: minus and plus icon buttons around a number that can be typed. Never
 * goes below one.
 */
export function QuantityStepper({
  label,
  value,
  onChange,
  decreaseLabel,
  increaseLabel,
  testID,
  decreaseTestID,
  increaseTestID,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  decreaseLabel: string;
  increaseLabel: string;
  testID?: string;
  decreaseTestID?: string;
  increaseTestID?: string;
}) {
  const { colors } = useColorScheme();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  const stepButton = ({
    icon,
    a11y,
    next,
    disabled,
    id,
  }: {
    icon: string;
    a11y: string;
    next: number;
    disabled: boolean;
    id?: string;
  }) => (
    <Pressable
      onPress={() => onChange(clampQuantity(next))}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
      android_ripple={{ borderless: true, color: colors.grey5 }}
      className="h-10 w-10 items-center justify-center rounded-full border"
      style={{ borderColor: colors.grey3, opacity: disabled ? 0.38 : 1 }}
      testID={id}
    >
      <Icon name={icon} size={20} color={colors.foreground} />
    </Pressable>
  );

  return (
    <View className="min-h-14 flex-row items-center gap-3 px-4">
      <Text variant="body" className="flex-1">
        {label}
      </Text>
      {stepButton({
        icon: 'minus',
        a11y: decreaseLabel,
        next: value - 1,
        disabled: value <= 1,
        id: decreaseTestID,
      })}
      <TextInput
        value={text}
        onChangeText={setText}
        onEndEditing={() => onChange(clampQuantity(text))}
        keyboardType="number-pad"
        selectTextOnFocus
        accessibilityLabel={label}
        testID={testID}
        className="min-w-12 text-center text-lg text-foreground"
        style={{ fontVariant: ['tabular-nums'] }}
      />
      {stepButton({
        icon: 'plus',
        a11y: increaseLabel,
        next: value + 1,
        disabled: value >= 999,
        id: increaseTestID,
      })}
    </View>
  );
}

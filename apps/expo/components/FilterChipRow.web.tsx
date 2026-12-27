import { Text } from '@packrat/ui/src/text';
import { Pressable, ScrollView } from 'react-native';
import type { FilterChipOption } from './FilterChipRow';

/** Web implementation of horizontally scrolling filter chips using React Native primitives. */
export function FilterChipRow({
  options,
  onToggle,
}: {
  options: readonly FilterChipOption[];
  onToggle: (key: string) => void;
}) {
  if (options.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 }}
    >
      {options.map((option) => (
        <Pressable
          key={option.key}
          testID={option.testID}
          accessibilityRole="button"
          accessibilityState={{ selected: option.selected }}
          onPress={() => onToggle(option.key)}
          className={
            option.selected
              ? 'rounded-full border border-secondary bg-secondary px-3 py-1.5'
              : 'rounded-full border border-border bg-card px-3 py-1.5'
          }
        >
          <Text
            variant="subhead"
            className={option.selected ? 'text-secondary-foreground' : 'text-foreground'}
          >
            {option.label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

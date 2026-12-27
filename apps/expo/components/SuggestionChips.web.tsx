import { Text } from '@packrat/ui/src/text';
import { Pressable, View } from 'react-native';

/** Web implementation of wrapping suggestion chips using React Native primitives. */
export function SuggestionChips({
  suggestions,
  value,
  onPick,
  testIDFor,
}: {
  suggestions: readonly string[];
  value: string;
  onPick: (value: string) => void;
  testIDFor: (value: string) => string;
}) {
  if (suggestions.length === 0) return null;
  const current = value.trim().toLowerCase();
  return (
    <View className="flex-row flex-wrap gap-2 px-4 pb-2">
      {suggestions.map((suggestion) => {
        const selected = suggestion.toLowerCase() === current;
        return (
          <Pressable
            key={suggestion}
            testID={testIDFor(suggestion)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onPick(suggestion)}
            className={
              selected
                ? 'rounded-full border border-secondary bg-secondary px-3 py-1.5'
                : 'rounded-full border border-border bg-card px-3 py-1.5'
            }
          >
            <Text
              variant="subhead"
              className={selected ? 'text-secondary-foreground' : 'text-foreground'}
            >
              {suggestion}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

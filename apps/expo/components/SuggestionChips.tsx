import { FilterChip, FlowRow, Text as JCText } from '@expo/ui/jetpack-compose';
import { testID as testIDModifier } from '@expo/ui/jetpack-compose/modifiers';
import { ThemedHost as Host } from '@packrat/ui/src/themed-host';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { View } from 'react-native';

/** Wrapping Material 3 chips that fill a text field with a suggestion, the current one selected. */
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
  const { colors } = useColorScheme();
  if (suggestions.length === 0) return null;
  const current = value.trim().toLowerCase();
  return (
    <View className="px-4 pb-2">
      <Host matchContents={{ vertical: true, horizontal: false }} style={{ width: '100%' }}>
        <FlowRow horizontalArrangement={{ spacedBy: 8 }} verticalArrangement={{ spacedBy: 8 }}>
          {suggestions.map((suggestion) => (
            <FilterChip
              key={suggestion}
              selected={suggestion.toLowerCase() === current}
              onClick={() => onPick(suggestion)}
              modifiers={[testIDModifier(testIDFor(suggestion))]}
              colors={{
                selectedContainerColor: colors.secondary,
                selectedLabelColor: colors.secondaryForeground,
                labelColor: colors.foreground,
              }}
            >
              <FilterChip.Label>
                <JCText>{suggestion}</JCText>
              </FilterChip.Label>
            </FilterChip>
          ))}
        </FlowRow>
      </Host>
    </View>
  );
}

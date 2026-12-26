import { FilterChip, Text as JCText, LazyRow } from '@expo/ui/jetpack-compose';
import { testID as testIDModifier } from '@expo/ui/jetpack-compose/modifiers';
import { ThemedHost as Host } from '@packrat/ui/src/themed-host';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';

export interface FilterChipOption {
  key: string;
  label: string;
  selected: boolean;
  testID: string;
}

/**
 * A horizontally scrolling row of Material 3 filter chips, pinned above the list it filters (M3
 * keeps filters outside the collection, and the Compose host stays out of the RN scroller).
 */
export function FilterChipRow({
  options,
  onToggle,
}: {
  options: readonly FilterChipOption[];
  onToggle: (key: string) => void;
}) {
  const { colors } = useColorScheme();
  const chipColors = {
    selectedContainerColor: colors.secondary,
    selectedLabelColor: colors.secondaryForeground,
    selectedLeadingIconColor: colors.secondaryForeground,
    labelColor: colors.foreground,
  };
  if (options.length === 0) return null;
  return (
    <Host matchContents={{ vertical: true, horizontal: false }} style={{ width: '100%' }}>
      <LazyRow
        horizontalArrangement={{ spacedBy: 8 }}
        contentPadding={{ start: 16, end: 16, top: 4, bottom: 8 }}
      >
        {options.map((option) => (
          <FilterChip
            key={option.key}
            selected={option.selected}
            onClick={() => onToggle(option.key)}
            colors={chipColors}
            modifiers={[testIDModifier(option.testID)]}
          >
            <FilterChip.Label>
              <JCText>{option.label}</JCText>
            </FilterChip.Label>
          </FilterChip>
        ))}
      </LazyRow>
    </Host>
  );
}

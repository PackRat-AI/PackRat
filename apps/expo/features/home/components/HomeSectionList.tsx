import { Text } from '@packrat/ui/src/text';
import { testIds } from 'expo-app/lib/testIds';
import type { ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import type { HomeRowId, HomeSection, HomeSectionId } from '../utils/homeSections';

type HomeSectionListProps = {
  sections: readonly HomeSection[];
  sectionTitles: Readonly<Record<HomeSectionId, string>>;
  rowComponents: Readonly<Record<HomeRowId, ComponentType>>;
};

/**
 * Titled groups of rows, each group one outlined rounded card. Every row draws its own full-width
 * hairline under itself, and the inner wrapper's negative margin tucks the last one under the
 * outline, so a row that renders nothing leaves no stacked divider behind.
 */
export function HomeSectionList({ sections, sectionTitles, rowComponents }: HomeSectionListProps) {
  return (
    <View className="gap-6">
      {sections.map((section) => (
        <View key={section.id} testID={testIds.home.section(section.id)}>
          <Text variant="subhead" className="mb-2 px-1 font-semibold text-primary">
            {sectionTitles[section.id]}
          </Text>
          <View className="overflow-hidden rounded-xl border-border bg-card" style={styles.outline}>
            <View style={styles.tuckLastDivider}>
              {section.rows.map((row) => {
                const Row = rowComponents[row];
                return <Row key={row} />;
              })}
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Same hairline as the row dividers so the outline and dividers are one weight.
  outline: { borderWidth: StyleSheet.hairlineWidth },
  tuckLastDivider: { marginBottom: -StyleSheet.hairlineWidth },
});

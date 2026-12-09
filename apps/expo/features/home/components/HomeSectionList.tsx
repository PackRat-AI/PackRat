import { Text } from '@packrat/ui/src/text';
import { testIds } from 'expo-app/lib/testIds';
import { type ComponentType, Fragment } from 'react';
import { View } from 'react-native';
import type { HomeRowId, HomeSection, HomeSectionId } from '../utils/homeSections';

type HomeSectionListProps = {
  sections: readonly HomeSection[];
  sectionTitles: Readonly<Record<HomeSectionId, string>>;
  rowComponents: Readonly<Record<HomeRowId, ComponentType>>;
};

/** Titled groups of rows, each group one soft rounded surface with no outline with dividers between its rows. */
export function HomeSectionList({ sections, sectionTitles, rowComponents }: HomeSectionListProps) {
  return (
    <View className="gap-6">
      {sections.map((section) => (
        <View key={section.id} testID={testIds.home.section(section.id)}>
          <Text variant="subhead" className="mb-2 px-1 font-semibold text-primary">
            {sectionTitles[section.id]}
          </Text>
          <View className="overflow-hidden rounded-xl bg-card">
            {section.rows.map((row, index) => {
              const Row = rowComponents[row];
              return (
                <Fragment key={row}>
                  {index > 0 ? <View className="ml-14 h-px bg-border" /> : null}
                  <Row />
                </Fragment>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

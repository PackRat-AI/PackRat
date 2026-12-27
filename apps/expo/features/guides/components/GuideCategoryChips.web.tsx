import { Text } from '@packrat/ui/src/text';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Pressable, ScrollView } from 'react-native';
import { guideCategoryLabel } from '../lib/categories';

interface GuideCategoryChipsProps {
  categories: string[];
  selected: string | undefined;
  onSelect: (category: string | undefined) => void;
}

/** Web implementation of single-select guide category chips. */
export function GuideCategoryChips({ categories, selected, onSelect }: GuideCategoryChipsProps) {
  const { t } = useTranslation();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 }}
    >
      <Pressable
        testID={testIds.guides.categoryChip('all')}
        accessibilityRole="button"
        accessibilityState={{ selected: selected === undefined }}
        onPress={() => onSelect(undefined)}
        className={
          selected === undefined
            ? 'rounded-full border border-secondary bg-secondary px-3 py-1.5'
            : 'rounded-full border border-border bg-card px-3 py-1.5'
        }
      >
        <Text
          variant="subhead"
          className={selected === undefined ? 'text-secondary-foreground' : 'text-foreground'}
        >
          {t('guides.all')}
        </Text>
      </Pressable>
      {categories.map((category) => {
        const isSelected = selected === category;
        return (
          <Pressable
            key={category}
            testID={testIds.guides.categoryChip(category)}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            onPress={() => onSelect(category)}
            className={
              isSelected
                ? 'rounded-full border border-secondary bg-secondary px-3 py-1.5'
                : 'rounded-full border border-border bg-card px-3 py-1.5'
            }
          >
            <Text
              variant="subhead"
              className={isSelected ? 'text-secondary-foreground' : 'text-foreground'}
            >
              {guideCategoryLabel({ slug: category, t })}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

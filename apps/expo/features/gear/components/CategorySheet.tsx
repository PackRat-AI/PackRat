import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { BottomSheetScrollView, BottomSheetTextInput } from '@expo/ui/community/bottom-sheet';
import { Sheet } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { forwardRef, useState } from 'react';
import { Pressable, View } from 'react-native';

/** Modal bottom sheet to move gear to an existing category or a new one. */
export const CategorySheet = forwardRef<
  BottomSheetModal,
  { categories: readonly string[]; onChoose: (category: string) => void }
>(function CategorySheet({ categories, onChoose }, ref) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const [draft, setDraft] = useState('');

  const choose = (category: string) => {
    const value = category.trim();
    if (!value) return;
    setDraft('');
    onChoose(value);
  };

  return (
    <Sheet
      ref={ref}
      snapPoints={['60%', '90%']}
      index={0}
      enablePanDownToClose
      onDismiss={() => setDraft('')}
      backgroundStyle={{ backgroundColor: colors.card }}
    >
      <View className="gap-1 px-4 pb-2">
        <Text variant="title3">{t('gear.categoryDialogTitle')}</Text>
        <Text variant="subhead" className="text-muted-foreground">
          {t('gear.categoryDialogMessage')}
        </Text>
      </View>
      <View className="flex-row items-center gap-2 px-4 py-2">
        <View className="flex-1 rounded-md border px-3" style={{ borderColor: colors.grey3 }}>
          <BottomSheetTextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={t('gear.newCategoryPlaceholder')}
            placeholderTextColor={colors.grey}
            returnKeyType="done"
            onSubmitEditing={() => choose(draft)}
            testID={testIds.gear.categoryDialogInput}
            style={{ minHeight: 48, fontSize: 16, color: colors.foreground }}
          />
        </View>
        <Button variant="filled" onPress={() => choose(draft)} disabled={!draft.trim()}>
          <Text>{t('gear.apply')}</Text>
        </Button>
      </View>
      <BottomSheetScrollView keyboardShouldPersistTaps="handled">
        {categories.map((category) => (
          <Pressable
            key={category}
            onPress={() => choose(category)}
            accessibilityRole="button"
            android_ripple={{ color: colors.grey5 }}
            className="min-h-14 flex-row items-center gap-4 px-4"
          >
            <Icon name="tag-outline" size={24} color={colors.grey} />
            <Text variant="body" className="flex-1" numberOfLines={1}>
              {category}
            </Text>
          </Pressable>
        ))}
        <View className="h-8" />
      </BottomSheetScrollView>
    </Sheet>
  );
});

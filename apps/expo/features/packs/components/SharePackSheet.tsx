import { Sheet, SheetView, type useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { cn } from 'expo-app/lib/cn';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Pressable, View } from 'react-native';

type SheetRef = ReturnType<typeof useSheetRef>;

type SharePackSheetProps = {
  sheetRef: SheetRef;
  name: string;
  itemCount: number;
  isPublic: boolean;
  onChangeAccess: (isPublic: boolean) => void;
  onShareLink: () => void;
};

/**
 * Who can see a pack, and its link. Sharing a pack means sharing its link, so
 * the link only goes out once the owner lets anyone with it see the pack.
 */
export function SharePackSheet({
  sheetRef,
  name,
  itemCount,
  isPublic,
  onChangeAccess,
  onShareLink,
}: SharePackSheetProps) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();

  return (
    <Sheet ref={sheetRef} enableDynamicSizing backgroundStyle={{ backgroundColor: colors.card }}>
      <SheetView className="px-4 pb-6">
        <View testID={testIds.packs.shareSheet}>
          <Text variant="title3" className="mb-4 text-center font-semibold">
            {t('packs.shareTitle')}
          </Text>

          <View className="mb-6 rounded-2xl border border-border bg-background px-4 py-3">
            <Text className="font-semibold" numberOfLines={2}>
              {name}
            </Text>
            <Text variant="footnote" className="mt-1 text-muted-foreground">
              {t('packs.shareItemCount', { count: itemCount })}
            </Text>
          </View>

          <Text variant="footnote" className="mb-2 uppercase text-muted-foreground">
            {t('packs.shareAccessLabel')}
          </Text>
          <View className="mb-6 gap-2">
            <AccessOption
              icon="lock-outline"
              label={t('packs.shareOnlyYou')}
              selected={!isPublic}
              onPress={() => onChangeAccess(false)}
              testID={testIds.packs.shareOnlyYou}
            />
            <AccessOption
              icon="earth"
              label={t('packs.shareAnyoneWithLink')}
              selected={isPublic}
              onPress={() => onChangeAccess(true)}
              testID={testIds.packs.shareAnyoneWithLink}
            />
          </View>

          <Button disabled={!isPublic} onPress={onShareLink} testID={testIds.packs.shareLinkBtn}>
            <Icon name="link-variant" size={18} color={isPublic ? '#fff' : colors.grey} />
            <Text>{t('packs.shareLink')}</Text>
          </Button>
          <Text variant="footnote" className="mt-3 text-center text-muted-foreground">
            {isPublic ? t('packs.shareFooterPublic') : t('packs.shareFooterPrivate')}
          </Text>
        </View>
      </SheetView>
    </Sheet>
  );
}

function AccessOption({
  icon,
  label,
  selected,
  onPress,
  testID,
}: {
  icon: 'lock-outline' | 'earth';
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      testID={testID}
      className={cn(
        'flex-row items-center gap-3 rounded-2xl px-4 py-4',
        selected ? 'bg-primary/15' : 'bg-background',
      )}
    >
      <Icon name={icon} size={22} color={selected ? colors.primary : colors.foreground} />
      <Text className={cn('flex-1', selected && 'text-primary')}>{label}</Text>
      <Icon
        name={selected ? 'radiobox-marked' : 'radiobox-blank'}
        size={22}
        color={selected ? colors.primary : colors.grey}
      />
    </Pressable>
  );
}

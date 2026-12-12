import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { BottomSheetScrollView, BottomSheetTextInput } from '@expo/ui/community/bottom-sheet';
import { Sheet } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { orderPacksForPicker } from 'expo-app/features/catalog/utils/addToPack';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { forwardRef, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useCreatePack, useDetailedPacks } from '../hooks';
import type { Pack } from '../types';

export interface PickedPack {
  id: string;
  name: string;
}

interface PackPickerSheetProps {
  /** Sheet heading; defaults to "Add to Pack". */
  title?: string;
  /** Packs to mark with a checkmark, e.g. those already holding the product. */
  checkedPackIds?: ReadonlySet<string>;
  /** Offer New Pack at the top; on by default. */
  allowCreate?: boolean;
  onSelect: (pack: PickedPack) => void;
  onDismiss?: () => void;
}

/**
 * Material 3 modal bottom sheet listing the user's packs, most recently edited first, with search
 * and New Pack at the top. A new pack is created inline and picked straight away, so a user with
 * no packs is never stuck.
 */
export const PackPickerSheet = forwardRef<BottomSheetModal, PackPickerSheetProps>(
  function PackPickerSheet(
    { title, checkedPackIds, allowCreate = true, onSelect, onDismiss },
    ref,
  ) {
    const { t } = useTranslation();
    const { colors } = useColorScheme();
    const formatGrams = useFormatGrams();
    const packs = useDetailedPacks();
    const createPack = useCreatePack();
    const [query, setQuery] = useState('');
    const [creating, setCreating] = useState(false);
    const [newName, setNewName] = useState('');

    const ordered = useMemo(() => orderPacksForPicker({ packs, query }), [packs, query]);

    const reset = () => {
      setQuery('');
      setCreating(false);
      setNewName('');
    };

    const choosePack = (pack: PickedPack) => {
      reset();
      onSelect(pack);
    };

    const create = () => {
      const name = newName.trim();
      if (!name) return;
      Sentry.addBreadcrumb({
        category: 'packPicker',
        message: 'Create pack inline',
        level: 'info',
      });
      const id = createPack({ name, category: 'hiking', isPublic: false });
      choosePack({ id, name });
    };

    return (
      <Sheet
        ref={ref}
        snapPoints={['70%', '92%']}
        index={0}
        enablePanDownToClose
        onDismiss={() => {
          reset();
          onDismiss?.();
        }}
        backgroundStyle={{ backgroundColor: colors.card }}
      >
        <View testID={testIds.packPicker.sheet} className="px-4 pb-2">
          <Text variant="title3" className="pb-3 pt-1">
            {title ?? t('packPicker.title')}
          </Text>
          <View
            className="h-12 flex-row items-center gap-3 rounded-full px-4"
            style={{ backgroundColor: colors.grey6 }}
          >
            <Icon name="magnify" size={22} color={colors.grey} />
            <BottomSheetTextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('packPicker.search')}
              placeholderTextColor={colors.grey}
              autoCorrect={false}
              testID={testIds.packPicker.search}
              style={{ flex: 1, fontSize: 16, color: colors.foreground }}
            />
          </View>
        </View>
        <BottomSheetScrollView keyboardShouldPersistTaps="handled">
          {creating ? (
            <View className="gap-3 px-4 py-3">
              <View className="rounded-md border px-3" style={{ borderColor: colors.primary }}>
                <BottomSheetTextInput
                  value={newName}
                  onChangeText={setNewName}
                  placeholder={t('packPicker.newPackName')}
                  placeholderTextColor={colors.grey}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={create}
                  testID={testIds.packPicker.newPackName}
                  style={{ minHeight: 52, fontSize: 16, color: colors.foreground }}
                />
              </View>
              <View className="flex-row justify-end gap-2">
                <Button variant="text" onPress={() => setCreating(false)}>
                  <Text>{t('common.cancel')}</Text>
                </Button>
                <Button
                  variant="filled"
                  onPress={create}
                  disabled={!newName.trim()}
                  testID={testIds.packPicker.newPackCreate}
                >
                  <Text>{t('packPicker.create')}</Text>
                </Button>
              </View>
            </View>
          ) : !allowCreate ? null : (
            <PickerRow
              icon="plus"
              iconColor={colors.primary}
              title={t('packPicker.newPack')}
              titleColor={colors.primary}
              onPress={() => setCreating(true)}
              testID={testIds.packPicker.newPack}
            />
          )}
          {ordered.length === 0 ? (
            <Text variant="body" className="px-6 py-6 text-center text-muted-foreground">
              {packs.length === 0 ? t('packPicker.noPacks') : t('packPicker.noMatches')}
            </Text>
          ) : (
            ordered.map((pack: Pack) => {
              const checked = checkedPackIds?.has(pack.id) ?? false;
              return (
                <PickerRow
                  key={pack.id}
                  icon="bag-personal-outline"
                  iconColor={colors.grey}
                  title={pack.name}
                  subtitle={t('packPicker.meta', {
                    count: pack.items.length,
                    weight: formatGrams(pack.totalWeight ?? 0),
                  })}
                  trailing={
                    checked ? <Icon name="check" size={24} color={colors.primary} /> : undefined
                  }
                  accessibilityHint={checked ? t('packPicker.holdsItem') : undefined}
                  onPress={() => choosePack({ id: pack.id, name: pack.name })}
                  testID={testIds.packPicker.pack(pack.id)}
                />
              );
            })
          )}
          <View className="h-8" />
        </BottomSheetScrollView>
      </Sheet>
    );
  },
);

function PickerRow({
  icon,
  iconColor,
  title,
  titleColor,
  subtitle,
  trailing,
  onPress,
  testID,
  accessibilityHint,
}: {
  icon: string;
  iconColor: string;
  title: string;
  titleColor?: string;
  subtitle?: string;
  trailing?: React.ReactNode;
  onPress: () => void;
  testID: string;
  accessibilityHint?: string;
}) {
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      android_ripple={{ color: colors.grey5 }}
      className="min-h-14 flex-row items-center gap-4 px-4 py-2"
    >
      <Icon name={icon} size={24} color={iconColor} />
      <View className="flex-1 gap-0.5">
        <Text
          variant="body"
          numberOfLines={1}
          style={titleColor ? { color: titleColor } : undefined}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text variant="subhead" className="text-muted-foreground" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  );
}

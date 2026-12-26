import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Pressable } from 'react-native';
import type { PackMembersResponse } from '../types';
import { AvatarStack } from './AvatarStack';

/** The member photos under a shared pack's title; tapping opens the members sheet. */
export function PackMembersRow({
  members,
  onPress,
}: {
  members: Pick<PackMembersResponse, 'owner' | 'members'>;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const people = [members.owner, ...members.members];
  return (
    <Pressable
      onPress={onPress}
      testID={testIds.sharedPacks.membersRow}
      accessibilityRole="button"
      accessibilityLabel={t('sharedPacks.detail.membersA11y')}
      android_ripple={{ color: colors.grey5, borderless: false }}
      className="-mx-2 min-h-12 flex-row items-center gap-3 self-start rounded-full px-2 py-1"
    >
      <AvatarStack people={people} max={5} size={32} ringColor={colors.background} />
      <Text variant="subhead" className="text-muted-foreground">
        {t('sharedPacks.peopleCount', { count: people.length })}
      </Text>
      <Icon name="chevron-right" size={18} color={colors.grey2} />
    </Pressable>
  );
}

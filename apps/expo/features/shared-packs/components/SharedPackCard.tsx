import { Text } from '@packrat/ui/src/text';
import { LeadingTile, ListCard, MetaRow } from 'expo-app/components/md3';
import { useUser } from 'expo-app/features/auth/hooks/useUser';
import { useFormatGrams } from 'expo-app/features/gear/lib/format';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { getRelativeTime } from 'expo-app/lib/utils/getRelativeTime';
import { View } from 'react-native';
import type { SharedPackCard as SharedPackCardData } from '../types';
import { lastChangedByLabel } from '../utils/format';
import { AvatarStack } from './AvatarStack';
import { PersonAvatar } from './PersonAvatar';

/**
 * One shared pack: photo or backpack tile, name with an unseen dot, the owner, weight and item
 * count, who changed it last, and the members as overlapping photos.
 */
export function SharedPackCard({
  pack,
  onPress,
}: {
  pack: SharedPackCardData;
  onPress: (pack: SharedPackCardData) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const formatGrams = useFormatGrams();
  const user = useUser();
  const myUserId = user?.id ?? null;

  const time = getRelativeTime({ dateValue: pack.updatedAt, t }).toLowerCase();
  const changer = lastChangedByLabel({ lastChangedBy: pack.lastChangedBy, myUserId });
  const changedLine =
    changer.kind === 'you'
      ? t('sharedPacks.changedByYou', { time })
      : changer.kind === 'person'
        ? t('sharedPacks.changedBy', { time, name: changer.name })
        : t('sharedPacks.changed', { time });
  const ownerName = pack.owner.userId === myUserId ? t('sharedPacks.you') : pack.owner.name;

  return (
    <ListCard onPress={() => onPress(pack)} testID={testIds.sharedPacks.card(pack.id)}>
      <View className="flex-row gap-4">
        <LeadingTile image={pack.image} icon="bag-personal-outline" />
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-2">
            <Text variant="body" className="flex-shrink font-medium" numberOfLines={1}>
              {pack.name}
            </Text>
            {pack.hasUnseenChanges ? (
              <View
                testID={testIds.sharedPacks.unseenDot(pack.id)}
                accessible
                accessibilityLabel={t('sharedPacks.unseenChanges')}
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: colors.primary }}
              />
            ) : null}
          </View>
          <View className="flex-row items-center gap-2">
            <PersonAvatar name={pack.owner.name} avatarUrl={pack.owner.avatarUrl} size={20} />
            <Text variant="subhead" className="flex-shrink text-muted-foreground" numberOfLines={1}>
              {ownerName}
            </Text>
          </View>
          <MetaRow
            items={[
              { icon: 'weight', label: formatGrams(pack.totalWeight), key: 'weight' },
              {
                icon: 'format-list-bulleted',
                label: t('sharedPacks.itemCount', { count: pack.itemCount }),
                key: 'items',
              },
            ]}
          />
          <Text variant="footnote" className="text-muted-foreground" numberOfLines={1}>
            {changedLine}
          </Text>
        </View>
        {pack.memberCount > 0 ? (
          <View className="self-start pt-1">
            <AvatarStack people={pack.members} total={pack.memberCount} max={3} size={28} />
          </View>
        ) : null}
      </View>
    </ListCard>
  );
}

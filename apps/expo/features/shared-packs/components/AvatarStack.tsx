import { Text } from '@packrat/ui/src/text';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { View } from 'react-native';
import type { SharedPackPerson } from '../types';
import { avatarStack } from '../utils/format';
import { PersonAvatar } from './PersonAvatar';

/** Overlapping member photos with a "+N" bubble, as in Google Photos shared albums. */
export function AvatarStack({
  people,
  total,
  max = 4,
  size = 28,
  ringColor,
}: {
  people: readonly SharedPackPerson[];
  /** Full head count, when `people` holds only some of them. */
  total?: number;
  max?: number;
  size?: number;
  ringColor?: string;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { visible, overflow } = avatarStack({ people, max, total });
  const ring = ringColor ?? colors.card;
  const overlap = Math.round(size * 0.3);
  return (
    <View
      className="flex-row items-center"
      accessible
      accessibilityLabel={t('sharedPacks.peopleCount', {
        count: Math.max(total ?? 0, people.length),
      })}
    >
      {visible.map((person, index) => (
        <View key={person.userId} style={{ marginLeft: index === 0 ? 0 : -overlap }}>
          <PersonAvatar
            name={person.name}
            avatarUrl={person.avatarUrl}
            size={size}
            ringColor={ring}
          />
        </View>
      ))}
      {overflow > 0 ? (
        <View
          style={{
            marginLeft: visible.length === 0 ? 0 : -overlap,
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 2,
            borderColor: ring,
            backgroundColor: colors.grey5,
          }}
          className="items-center justify-center"
        >
          <Text
            className="font-medium"
            style={{ color: colors.foreground, fontSize: Math.round(size * 0.36) }}
          >
            {t('sharedPacks.moreMembers', { count: overflow })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

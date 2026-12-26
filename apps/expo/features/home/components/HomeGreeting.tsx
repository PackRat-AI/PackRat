import { Avatar, AvatarFallback, AvatarImage } from '@packrat/ui/src/avatar';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useUser } from 'expo-app/features/auth/hooks/useUser';
import { useDistanceUnit } from 'expo-app/features/trip-stats/hooks/useDistanceUnit';
import { useTripStatsRecord } from 'expo-app/features/trip-stats/hooks/useTripStats';
import { formatDistance } from 'expo-app/features/trip-stats/utils/units';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { greetingName, greetingPeriod, homeStatsLine } from '../utils/homeSections';

/** "4 trips this year · 61 mi", opening Trip Stats. The plain subtitle until a trip has finished. */
function GreetingSubtitle() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const router = useRouter();
  const unit = useDistanceUnit();
  const enableTrips = useFeatureFlag('enableTrips');
  const enableTripStats = useFeatureFlag('enableTripStats');
  const record = useTripStatsRecord();
  const line = enableTrips && enableTripStats ? homeStatsLine(record) : null;

  if (!line) {
    return (
      <Text variant="subhead" className="text-muted-foreground">
        {t('home.subtitle')}
      </Text>
    );
  }

  const trips = t('tripStats.countTrips', { count: line.trips });
  const summary = t(`home.statsLine.${line.scope}`, { trips });
  const label =
    line.distance == null
      ? summary
      : t('home.statsLine.withDistance', {
          summary,
          distance: formatDistance({ metres: line.distance, unit }),
        });

  return (
    <Pressable
      onPress={() => router.push('/trip-stats')}
      accessibilityRole="button"
      accessibilityLabel={t('home.statsLine.a11y', { label })}
      hitSlop={8}
      testID={testIds.home.statsLine}
      className="flex-row items-center self-start"
    >
      <Text variant="subhead" className="text-primary" numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevron-right" size={16} color={colors.primary} />
    </Pressable>
  );
}

/** Time-of-day greeting by first name, with the avatar opening the profile. */
export function HomeGreeting() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const router = useRouter();
  const user = useUser();
  const name = greetingName(user?.firstName);
  const greeting = t(`home.greeting.${greetingPeriod(new Date().getHours())}`);
  const initials = name ? name.slice(0, 1).toUpperCase() : '';

  return (
    <View className="mb-6 flex-row items-center gap-3 px-1">
      <Pressable
        onPress={() => router.navigate('/profile')}
        accessibilityRole="button"
        accessibilityLabel={t('home.openProfile')}
        hitSlop={8}
      >
        {user ? (
          <Avatar alt={t('home.openProfile')} className="h-11 w-11">
            {user.avatarUrl ? <AvatarImage source={{ uri: user.avatarUrl }} /> : null}
            <AvatarFallback>
              {initials ? (
                <Text className="font-semibold">{initials}</Text>
              ) : (
                <Icon name="account" size={22} color={colors.primary} />
              )}
            </AvatarFallback>
          </Avatar>
        ) : (
          <View className="h-11 w-11 items-center justify-center rounded-full bg-primary/10">
            <Icon name="account-circle" size={26} color={colors.primary} />
          </View>
        )}
      </Pressable>
      <View className="flex-1">
        <Text
          variant="title2"
          className="font-bold"
          numberOfLines={2}
          testID={testIds.home.greeting}
        >
          {name ? t('home.greetingWithName', { greeting, name }) : greeting}
        </Text>
        <GreetingSubtitle />
      </View>
    </View>
  );
}

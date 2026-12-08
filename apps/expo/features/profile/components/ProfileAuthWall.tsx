import { getAppBarOptions } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { Icon } from 'expo-app/components/Icon';
import { ListRow, RowChevron, SectionHeader } from 'expo-app/components/md3';
import { useTripStatsRecord } from 'expo-app/features/trip-stats/hooks/useTripStats';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, usePathname, useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ProfileSettingsButton } from './ProfileSettingsButton';

/** The profile for a hiker without an account: what stays on the phone, and what an account adds. */
export function ProfileAuthWall() {
  const router = useRouter();
  const currentRoute = usePathname();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const enableTripStats = useFeatureFlag('enableTripStats');
  const tripStats = useTripStatsRecord();

  const benefits = [
    { key: 'sync', icon: 'cloud-outline', title: t('profile.benefitSyncTitle') },
    { key: 'shared', icon: 'account-multiple-outline', title: t('profile.benefitSharedTitle') },
    { key: 'feed', icon: 'forum-outline', title: t('profile.benefitFeedTitle') },
    { key: 'ai', icon: 'creation-outline', title: t('profile.benefitAiTitle') },
  ];

  return (
    <>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('profile.profile'),
          headerBackVisible: false,
          headerRight: () => <ProfileSettingsButton />,
        }}
      />
      <ScrollView contentContainerClassName="pb-6">
        <View
          testID={testIds.profile.guestCard}
          className="mx-4 mt-4 flex-row items-center gap-4 rounded-xl border border-border p-4"
          style={{ backgroundColor: colors.card }}
        >
          <View
            className="h-14 w-14 items-center justify-center rounded-full"
            style={{ backgroundColor: colors.secondary }}
          >
            <Icon name="account-outline" size={28} color={colors.secondaryForeground} />
          </View>
          <View className="flex-1 gap-1">
            <Text variant="title3" className="font-medium">
              {t('profile.guestTitle')}
            </Text>
            <Text variant="subhead" className="text-muted-foreground">
              {t('profile.guestBody')}
            </Text>
          </View>
        </View>

        {enableTripStats && tripStats.hasTrips ? (
          <View className="pt-2">
            <ListRow
              icon="chart-box-outline"
              title={t('tripStats.title')}
              testID={testIds.tripStats.profileRow}
              onPress={() => router.push('/trip-stats')}
              trailing={<RowChevron />}
            />
          </View>
        ) : null}

        <View className="px-4 pt-6">
          <Button
            className="w-full"
            variant="filled"
            label={t('profile.createAccount')}
            testID={testIds.profile.createAccountBtn}
            onPress={() => router.push({ pathname: '/auth', params: { redirectTo: currentRoute } })}
          />
        </View>

        <SectionHeader title={t('profile.accountAdds')} />
        {benefits.map((benefit) => (
          <ListRow key={benefit.key} icon={benefit.icon} title={benefit.title} />
        ))}
        <AndroidTabBarInsetFix />
      </ScrollView>
    </>
  );
}

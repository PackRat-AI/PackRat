import { use$ } from '@legendapp/state/react';
import { clientEnvs } from '@packrat/env/expo-client';
import { isRemoteUrl } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { getAppBarOptions } from '@packrat/ui/src/app-bar';
import { Avatar, AvatarFallback } from '@packrat/ui/src/avatar';
import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { Icon } from 'expo-app/components/Icon';
import { ListRow, RowChevron, SectionHeader, StatGrid } from 'expo-app/components/md3';
import { showSignOutPromptAtom } from 'expo-app/features/auth/atoms/authAtoms';
import { withAuthWall } from 'expo-app/features/auth/hocs';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { useUser } from 'expo-app/features/auth/hooks/useUser';
import { openReauthPrompt } from 'expo-app/features/auth/lib/session';
import { sessionExpired } from 'expo-app/features/auth/store';
import { CachedImage } from 'expo-app/features/packs/components/CachedImage';
import { useImagePicker } from 'expo-app/features/packs/hooks/useImagePicker';
import { usePacks } from 'expo-app/features/packs/hooks/usePacks';
import { uploadImage } from 'expo-app/features/packs/utils/uploadImage';
import { profileNoticeAtom } from 'expo-app/features/profile/atoms/profileNoticeAtom';
import { ProfileAuthWall, ProfileSettingsButton } from 'expo-app/features/profile/components';
import { useSharedPacksCount } from 'expo-app/features/profile/hooks/useSharedPacksCount';
import { useUpdateProfile } from 'expo-app/features/profile/hooks/useUpdateProfile';
import { formatMemberSince } from 'expo-app/features/profile/utils/formatMemberSince';
import { useTripStatsRecord } from 'expo-app/features/trip-stats/hooks/useTripStats';
import { useTrips } from 'expo-app/features/trips/hooks/useTrips';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { cn } from 'expo-app/lib/cn';
import { hasUnsyncedChanges } from 'expo-app/lib/hasUnsyncedChanges';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { handlePermissionDenied } from 'expo-app/lib/permissions/permissionDeniedAlert';
import { testIds } from 'expo-app/lib/testIds';
import { buildPackTemplateItemImageUrl } from 'expo-app/lib/utils/buildPackTemplateItemImageUrl';
import { getRemoteImageCacheKey } from 'expo-app/lib/utils/getRemoteImageCacheKey';
import * as FileSystem from 'expo-file-system/legacy';
import { Link, router, Stack, useFocusEffect } from 'expo-router';
import { useAtom, useSetAtom } from 'jotai';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function DemoIcon() {
  const { colors } = useColorScheme();
  if (clientEnvs.NODE_ENV !== 'development') return null;

  return (
    <Link href="/demo" asChild>
      <Pressable className="h-12 w-12 items-center justify-center">
        {({ pressed }) => (
          <View className={cn(pressed ? 'opacity-50' : 'opacity-90')}>
            <Icon name="tag-outline" color={colors.foreground} />
          </View>
        )}
      </Pressable>
    </Link>
  );
}

function Profile() {
  const user = useUser();
  const { t } = useTranslation();
  const needsSignIn = use$(sessionExpired);
  const enableTripStats = useFeatureFlag('enableTripStats');
  const tripStats = useTripStatsRecord();
  const snackbarRef = useRef<SnackbarHandle>(null);
  const [notice, setNotice] = useAtom(profileNoticeAtom);

  // The name editor sets a notice before it closes; it is shown here, where the change is visible.
  useFocusEffect(
    useCallback(() => {
      if (notice !== 'nameSaved') return;
      setNotice(null);
      void snackbarRef.current?.show({ message: t('profile.nameSaved') });
    }, [notice, setNotice, t]),
  );

  const memberSince = formatMemberSince(user?.createdAt);

  return (
    <>
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('profile.profile'),
          headerBackVisible: false,
          headerRight: () => (
            <View className="flex-row items-center">
              <DemoIcon />
              <ProfileSettingsButton />
            </View>
          ),
        }}
      />

      <ScrollView contentContainerClassName="pb-6">
        <ProfileHeader />

        {needsSignIn ? <SignInAgainCard /> : null}

        <SectionHeader title={t('profile.account')} />
        <ListRow
          icon="account-outline"
          title={t('common.name')}
          supporting={displayNameFor(user)}
          testID={testIds.profile.nameEditBtn}
          onPress={() => router.push('/(app)/(tabs)/profile/name')}
          trailing={<RowChevron />}
        />
        <ListRow
          icon="email-outline"
          title={t('common.email')}
          supporting={user?.email ?? ''}
          testID={testIds.profile.emailRow}
        />
        {memberSince ? (
          <ListRow
            icon="calendar-month-outline"
            title={t('profile.memberSinceLabel')}
            supporting={memberSince}
            testID={testIds.profile.memberSinceRow}
          />
        ) : null}
        {enableTripStats && tripStats.hasTrips ? (
          <ListRow
            icon="chart-box-outline"
            title={t('tripStats.title')}
            testID={testIds.tripStats.profileRow}
            onPress={() => router.push('/trip-stats')}
            trailing={<RowChevron />}
          />
        ) : null}

        <SignOutButton />
        <DeleteAccountRow />
        <AndroidTabBarInsetFix />
      </ScrollView>

      <Snackbar ref={snackbarRef} testID={testIds.profile.snackbar} />
    </>
  );
}

export default withAuthWall({ Component: Profile, AuthWall: ProfileAuthWall });

type ProfileUser = ReturnType<typeof useUser>;

function displayNameFor(user: ProfileUser): string {
  if (user?.firstName && user?.lastName) return `${user.firstName} ${user.lastName}`;
  return user?.firstName || user?.email?.split('@')[0] || '';
}

function initialsFor(user: ProfileUser): string {
  if (user?.firstName && user?.lastName) return `${user.firstName[0]}${user.lastName[0]}`;
  return user?.email?.substring(0, 2).toUpperCase() || '?';
}

function ProfileHeader() {
  const user = useUser();
  const { updateProfile } = useUpdateProfile();
  const { pickImage } = useImagePicker();
  const [isUploading, setIsUploading] = useState(false);
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const packs = usePacks();
  const trips = useTrips();
  const enableTrips = useFeatureFlag('enableTrips');
  const enableSharedPacks = useFeatureFlag('enableSharedPacks');
  const sharedPacksCount = useSharedPacksCount();

  const displayName = displayNameFor(user);

  // Build the full avatar URL from the stored R2 key or an absolute URL
  const avatarKey = user?.avatarUrl ?? null;
  const avatarUri = avatarKey ? buildPackTemplateItemImageUrl(avatarKey) : null;

  function renderAvatarImage() {
    if (!avatarKey || !avatarUri) return null;
    // R2-hosted avatars cache by their object key; absolute OAuth URLs aren't valid
    // cache filenames, so derive a stable key from the URL instead.
    const cacheKey = isRemoteUrl(avatarKey)
      ? getRemoteImageCacheKey({ url: avatarUri, prefix: 'oauth-avatar' })
      : avatarKey;
    return (
      <CachedImage
        imageObjectKey={cacheKey}
        imageRemoteUrl={avatarUri}
        className="aspect-square h-full w-full"
      />
    );
  }

  async function handleAvatarPress() {
    try {
      const image = await pickImage();
      if (!image) return;

      const info = await FileSystem.getInfoAsync(image.uri);
      if (info.exists && 'size' in info && info.size > AVATAR_MAX_BYTES) {
        showAlert({ title: t('profile.imageTooLargeTitle'), message: t('profile.imageTooLarge') });
        return;
      }

      setIsUploading(true);
      Sentry.addBreadcrumb({ category: 'profile', message: 'Uploading avatar', level: 'info' });
      const remoteFileName = await uploadImage({ fileName: image.fileName, uri: image.uri });
      if (remoteFileName) {
        const success = await updateProfile({ avatarUrl: remoteFileName });
        if (!success) {
          showAlert({ title: t('profile.photoNotSaved'), message: t('profile.tryAgainMessage') });
        }
      }
    } catch (err) {
      if (!handlePermissionDenied(err)) {
        Sentry.captureException(err, {
          tags: { feature: 'profile', action: 'handleAvatarPress' },
        });
        showAlert({ title: t('profile.photoNotSaved'), message: t('profile.tryAgainMessage') });
      }
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <View className="items-center gap-1 px-4 pt-4 pb-2">
      <Pressable
        onPress={handleAvatarPress}
        disabled={isUploading}
        accessibilityRole="button"
        accessibilityLabel={t('profile.changePhoto')}
        testID={testIds.profile.avatarBtn}
      >
        <Avatar alt={displayName} className="h-24 w-24">
          {renderAvatarImage()}
          <AvatarFallback style={{ backgroundColor: colors.secondary }}>
            <Text
              variant="largeTitle"
              className="font-medium"
              style={{ color: colors.secondaryForeground }}
            >
              {initialsFor(user)}
            </Text>
          </AvatarFallback>
        </Avatar>
        {isUploading ? (
          <View className="absolute inset-0 items-center justify-center rounded-full bg-black/40">
            <ActivityIndicator color="white" />
          </View>
        ) : (
          <View
            className="absolute right-0 bottom-0 h-8 w-8 items-center justify-center rounded-full"
            style={{
              backgroundColor: colors.primary,
              borderWidth: 2,
              borderColor: colors.background,
            }}
          >
            <Icon name="camera-outline" size={16} color={colors.primaryForeground} />
          </View>
        )}
      </Pressable>
      <Text variant="title2" className="pt-3 font-semibold">
        {displayName}
      </Text>
      <Text variant="subhead" className="text-muted-foreground">
        {user?.email ?? ''}
      </Text>
      <View className="w-full pt-5">
        <StatGrid
          className="mx-0"
          stats={[
            {
              key: 'packs',
              label: t('profile.packsStat'),
              value: String(packs.length),
              testID: testIds.profile.packsCount,
              onPress: () => router.push('/(app)/(tabs)/packs'),
            },
            enableTrips && {
              key: 'trips',
              label: t('profile.tripsStat'),
              value: String(trips.length),
              testID: testIds.profile.tripsCount,
              onPress: () => router.push('/(app)/(tabs)/trips'),
            },
            enableSharedPacks &&
              sharedPacksCount !== null && {
                key: 'shared',
                label: t('profile.sharedPacksStat'),
                value: String(sharedPacksCount),
                testID: testIds.profile.sharedPacksCount,
                onPress: () => router.push('/shared-packs'),
              },
          ]}
        />
      </View>
    </View>
  );
}

/** Shown while the sign-in has lapsed: the one action that puts the account back in step. */
function SignInAgainCard() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <View
      className="mx-4 mt-4 gap-3 rounded-xl border border-border p-4"
      style={{ backgroundColor: colors.card }}
    >
      <View className="flex-row items-start gap-4">
        <Icon name="cloud-sync-outline" size={24} color={colors.primary} />
        <View className="flex-1 gap-1">
          <Text variant="body" className="font-medium">
            {t('profile.signInToSync')}
          </Text>
          <Text variant="subhead" className="text-muted-foreground">
            {t('profile.signInToSyncHint')}
          </Text>
        </View>
      </View>
      <View className="items-end">
        <Button
          variant="filled"
          testID={testIds.reauth.profileRow}
          onPress={openReauthPrompt}
          label={t('auth.signInToSyncAction')}
        />
      </View>
    </View>
  );
}

function SignOutButton() {
  const { signOut } = useAuth();
  const { t } = useTranslation();
  const setShowSignOutPrompt = useSetAtom(showSignOutPromptAtom);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    await signOut();
    setIsSigningOut(false);
    // signOut() has completed: auth cleared, spinner showing, auto-navigation
    // suppressed. AppLayout's spinner asks the user what to do next.
    setShowSignOutPrompt(true);
  };

  const confirmSignOut = () => {
    if (hasUnsyncedChanges()) {
      showAlert({
        title: t('profile.stillSavingTitle'),
        message: t('profile.stillSavingMessage'),
        buttons: [
          { text: t('profile.wait'), style: 'cancel' },
          { text: t('profile.signOutAnyway'), style: 'destructive', onPress: handleSignOut },
        ],
      });
      return;
    }
    showAlert({
      title: t('auth.signOutConfirmTitle'),
      message: t('auth.signOutConfirmMessage'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('profile.signOut'), style: 'destructive', onPress: handleSignOut },
      ],
    });
  };

  return (
    <View className="px-4 pt-8 pb-2">
      {isSigningOut ? (
        <View className="h-10 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : (
        <Button
          className="w-full"
          variant="outlined"
          icon="logout"
          label={t('profile.signOut')}
          testID={testIds.profile.signOutBtn}
          onPress={confirmSignOut}
        />
      )}
    </View>
  );
}

function DeleteAccountRow() {
  const { deleteAccount } = useAuth();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      // Deletes the account, clears this device and restarts signed out.
      await deleteAccount();
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'profile', action: 'deleteAccount' } });
      showAlert({
        title: t('profile.deleteAccountFailedTitle'),
        message: t('profile.deleteAccountFailedMessage'),
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <View className="pt-4">
      <ListRow
        icon="delete-outline"
        title={t('profile.deleteAccount')}
        tone="error"
        disabled={isDeleting}
        testID={testIds.profile.deleteAccountBtn}
        trailing={isDeleting ? <ActivityIndicator color={colors.destructive} /> : null}
        onPress={() =>
          showAlert({
            title: t('profile.deleteAccountConfirmTitle'),
            message: t('profile.deleteAccountConfirmMessage'),
            buttons: [
              { text: t('common.cancel'), style: 'cancel' },
              {
                text: t('profile.deleteAccountConfirm'),
                style: 'destructive',
                onPress: () => void handleDelete(),
              },
            ],
          })
        }
      />
    </View>
  );
}

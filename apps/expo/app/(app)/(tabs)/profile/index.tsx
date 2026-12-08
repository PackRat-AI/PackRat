import { use$ } from '@legendapp/state/react';
import { clientEnvs } from '@packrat/env/expo-client';
import { isRemoteUrl, isString } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Avatar, AvatarFallback } from '@packrat/ui/src/avatar';
import { Button } from '@packrat/ui/src/button';
import { List, ListItem, type ListRenderItemInfo, ListSectionHeader } from '@packrat/ui/src/list';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { AndroidTabBarInsetFix } from 'expo-app/components/AndroidTabBarInsetFix';
import { Icon } from 'expo-app/components/Icon';
import { showSignOutPromptAtom } from 'expo-app/features/auth/atoms/authAtoms';
import { withAuthWall } from 'expo-app/features/auth/hocs';
import { useAuth } from 'expo-app/features/auth/hooks/useAuth';
import { useUser } from 'expo-app/features/auth/hooks/useUser';
import { openReauthPrompt } from 'expo-app/features/auth/lib/session';
import { sessionExpired } from 'expo-app/features/auth/store';
import { CachedImage } from 'expo-app/features/packs/components/CachedImage';
import { useImagePicker } from 'expo-app/features/packs/hooks/useImagePicker';
import { uploadImage } from 'expo-app/features/packs/utils/uploadImage';
import { ProfileAuthWall } from 'expo-app/features/profile/components';
import { useUpdateProfile } from 'expo-app/features/profile/hooks/useUpdateProfile';
import { useTripStatsRecord } from 'expo-app/features/trip-stats/hooks/useTripStats';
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
import { Link, router, Stack } from 'expo-router';
import { useSetAtom } from 'jotai';
import { type ReactNode, useState } from 'react';
import { Platform, Pressable, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function SettingsIcon() {
  const { colors } = useColorScheme();
  return (
    <Link href="/settings" asChild>
      <Pressable testID={testIds.profile.settingsBtn} className="opacity-80">
        {({ pressed }) => (
          <View className={cn(pressed ? 'opacity-50' : 'opacity-90')}>
            <Icon name="cog-outline" color={colors.foreground} />
          </View>
        )}
      </Pressable>
    </Link>
  );
}

function SignInToSyncIcon() {
  const { colors } = useColorScheme();
  return (
    <View className="pl-4 pr-1">
      <Icon
        name="cloud-sync-outline"
        materialIcon={{ type: 'MaterialCommunityIcons', name: 'cloud-sync-outline' }}
        size={24}
        color={colors.primary}
      />
    </View>
  );
}

function DemoIcon() {
  const { colors } = useColorScheme();
  if (clientEnvs.NODE_ENV !== 'development') return null;

  return (
    <Link href="/demo" asChild>
      <Pressable className="opacity-80">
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
  const appBarScroll = useTopAppBarScroll();

  const SCREEN_OPTIONS = {
    ...getAppBarOptions(),
    title: t('profile.profile'),
    headerBackVisible: false,
    headerRight: () => (
      <View className="flex-row items-center gap-2 pr-2 pl-2">
        <DemoIcon />

        <SettingsIcon />
      </View>
    ),
  } as const;

  const needsSignIn = use$(sessionExpired);
  const enableTripStats = useFeatureFlag('enableTripStats');
  const tripStats = useTripStatsRecord();

  // Generate display data based on user information
  const displayName =
    user?.firstName && user?.lastName
      ? `${user.firstName} ${user.lastName}`
      : user?.email?.split('@')[0] || 'User';

  const email = user?.email || '';

  // Create data array with user information
  const DATA: DataItem[] = [
    ...(Platform.OS !== 'ios' ? [t('profile.accountInformation')] : []),
    ...(needsSignIn
      ? [
          {
            id: 'sign-in-to-sync',
            title: t('profile.signInToSync'),
            subTitle: t('profile.signInToSyncHint'),
            testID: testIds.reauth.profileRow,
            leftView: <SignInToSyncIcon />,
            onPress: openReauthPrompt,
          },
        ]
      : []),
    {
      id: 'name',
      title: t('common.name'),
      testID: testIds.profile.nameEditBtn,
      onPress: () => router.push('/(app)/(tabs)/profile/name'),
      ...(Platform.OS === 'ios' ? { value: displayName } : { subTitle: displayName }),
    },
    {
      id: 'email',
      title: t('common.email'),
      ...(Platform.OS === 'ios' ? { value: email } : { subTitle: email }),
    },
    ...(enableTripStats && tripStats.hasTrips
      ? [
          {
            id: 'trip-stats',
            title: t('tripStats.title'),
            testID: testIds.tripStats.profileRow,
            onPress: () => router.push('/trip-stats'),
          },
        ]
      : []),
  ];

  return (
    <>
      <Stack.Screen options={SCREEN_OPTIONS} />

      <List
        variant="insets"
        data={DATA}
        sectionHeaderAsGap={Platform.OS === 'ios'}
        renderItem={renderItem}
        {...appBarScroll}
        ListHeaderComponent={
          <>
            <TopAppBarLargeTitle title={t('profile.profile')} />
            <ListHeaderComponent />
          </>
        }
        ListFooterComponent={<ListFooterComponent />}
      />
    </>
  );
}

export default withAuthWall({ Component: Profile, AuthWall: ProfileAuthWall });

function renderItem(info: ListRenderItemInfo<DataItem>) {
  return <Item info={info} />;
}

function Item({ info }: { info: ListRenderItemInfo<DataItem> }) {
  if (isString(info.item)) {
    return <ListSectionHeader {...info} />;
  }
  return (
    <ListItem
      titleClassName="text-lg"
      testID={info.item.testID}
      onPress={info.item.onPress}
      leftView={info.item.leftView}
      rightView={
        <View className="flex-1 flex-row items-center gap-0.5 px-2">
          {!!info.item.value && <Text className="text-muted-foreground">{info.item.value}</Text>}
        </View>
      }
      {...info}
    />
  );
}

function ListHeaderComponent() {
  const user = useUser();
  const { updateProfile } = useUpdateProfile();
  const { pickImage } = useImagePicker();
  const [isUploading, setIsUploading] = useState(false);
  const { t } = useTranslation();
  const { colors } = useColorScheme();

  const initials =
    user?.firstName && user?.lastName
      ? `${user.firstName[0]}${user.lastName[0]}`
      : user?.email?.substring(0, 2).toUpperCase() || 'U';

  const displayName =
    user?.firstName && user?.lastName
      ? `${user.firstName} ${user.lastName}`
      : user?.email?.split('@')[0] || 'User';

  const username = user?.email || '';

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

      // Validate file size before uploading (5 MB limit)
      const info = await FileSystem.getInfoAsync(image.uri);
      if (info.exists && 'size' in info && info.size > AVATAR_MAX_BYTES) {
        showAlert({ title: t('errors.somethingWentWrong'), message: t('profile.imageTooLarge') });
        return;
      }

      setIsUploading(true);
      const remoteFileName = await uploadImage({ fileName: image.fileName, uri: image.uri });
      if (remoteFileName) {
        const success = await updateProfile({ avatarUrl: remoteFileName });
        if (!success) {
          showAlert({ title: t('errors.somethingWentWrong'), message: t('errors.tryAgain') });
        }
      }
    } catch (err) {
      if (!handlePermissionDenied(err)) {
        Sentry.captureException(err, {
          tags: { feature: 'profile', action: 'handleAvatarPress' },
        });
        showAlert({ title: t('errors.somethingWentWrong'), message: t('errors.tryAgain') });
      }
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <SafeAreaView className="ios:pb-8 items-center pb-4" edges={['bottom']}>
      <TouchableOpacity onPress={handleAvatarPress} disabled={isUploading}>
        <Avatar alt={`${displayName}'s Profile`} className="h-24 w-24">
          {renderAvatarImage()}
          <AvatarFallback>
            <Text
              variant="largeTitle"
              className={cn(
                'font-medium text-white dark:text-background',
                Platform.OS === 'ios' && 'dark:text-foreground',
              )}
            >
              {initials}
            </Text>
          </AvatarFallback>
        </Avatar>
        {isUploading && (
          <View className="absolute inset-0 items-center justify-center rounded-full bg-black/40">
            <ActivityIndicator color="white" />
          </View>
        )}
        {!isUploading && (
          <View
            className="absolute bottom-0 right-0 items-center justify-center rounded-full p-1.5"
            style={{
              backgroundColor: colors.grey,
              borderWidth: 2,
              borderColor: colors.background,
            }}
          >
            <Icon name="camera" size={14} color={colors.background} />
          </View>
        )}
      </TouchableOpacity>
      <View className="p-1" />
      <Text variant="title1">{displayName}</Text>
      <Text className="text-muted-foreground">{username}</Text>
    </SafeAreaView>
  );
}

function ListFooterComponent() {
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

  return (
    <>
      <View className="ios:px-0 px-4 pt-8">
        <Button
          testID={testIds.profile.signOutBtn}
          disabled={isSigningOut}
          onPress={() => {
            if (hasUnsyncedChanges()) {
              // Use native Alert on both platforms so the dialog buttons are
              // accessible to automated testing tools (custom portal-based
              // dialogs are not surfaced in XCTest/UIAutomator accessibility trees).
              showAlert({
                title: t('profile.syncInProgress'),
                message: t('profile.syncMessage'),
                buttons: [
                  { text: t('common.cancel'), style: 'cancel' },
                  { text: t('auth.proceedLogOut'), style: 'destructive', onPress: handleSignOut },
                ],
              });
              return;
            }
            showAlert({
              title: t('auth.signOutConfirmTitle'),
              message: t('auth.signOutConfirmMessage'),
              buttons: [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('auth.signOutConfirm'), style: 'destructive', onPress: handleSignOut },
              ],
            });
          }}
          size="lg"
          variant={Platform.select({ ios: 'primary', default: 'secondary' })}
          className="border-border bg-card"
        >
          {isSigningOut ? (
            <ActivityIndicator className="text-destructive" />
          ) : (
            <Text className="text-destructive">{t('auth.logOut')}</Text>
          )}
        </Button>
      </View>
      <AndroidTabBarInsetFix />
    </>
  );
}

type DataItem =
  | string
  | {
      id: string;
      title: string;
      value?: string;
      subTitle?: string;
      leftView?: ReactNode;
      onPress?: () => void;
      testID?: string;
    };

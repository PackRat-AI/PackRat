import { Button } from '@packrat/ui/src/button';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { EmptyState } from 'expo-app/components/md3';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useJoinSharedPack } from '../hooks/useSharedPacks';
import { useSharedPacksAvailable } from '../hooks/useSharedPacksAvailable';
import { isEarlyAccessError, isNotMemberError } from '../utils/errors';

/**
 * An invite link, `packratai.com/packs/join/{token}`: joins the pack, then opens it in place of
 * this screen. A reset or turned-off link lands on a plain explanation instead.
 */
export function JoinSharedPackScreen({ token }: { token: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { canQuery } = useSharedPacksAvailable();
  const join = useJoinSharedPack();
  const started = useRef(false);
  const { mutate } = join;

  useEffect(() => {
    if (!canQuery || started.current) return;
    started.current = true;
    mutate(token, {
      onSuccess: ({ packId }) => router.replace({ pathname: '/pack/[id]', params: { id: packId } }),
    });
  }, [canQuery, mutate, router, token]);

  const header = <Stack.Screen options={{ title: t('sharedPacks.title') }} />;

  if (join.isError && isNotMemberError(join.error)) {
    return (
      <View className="flex-1 bg-background" testID={testIds.sharedPacks.joinDeadState}>
        {header}
        <EmptyState
          icon="link-variant-off"
          title={t('sharedPacks.join.deadTitle')}
          body={t('sharedPacks.join.deadBody')}
          action={
            <Button variant="filled" onPress={() => router.replace('/shared-packs')}>
              <Text>{t('sharedPacks.join.goToShared')}</Text>
            </Button>
          }
        />
      </View>
    );
  }

  if (join.isError && isEarlyAccessError(join.error)) {
    return (
      <View className="flex-1 bg-background">
        {header}
        <EmptyState
          icon="star-four-points-outline"
          title={t('sharedPacks.earlyAccessTitle')}
          body={t('sharedPacks.earlyAccessBody')}
          action={
            <Button
              variant="filled"
              onPress={() =>
                router.push({ pathname: '/paywall', params: { featureKey: 'shared-packs' } })
              }
            >
              <Text>{t('sharedPacks.seePro')}</Text>
            </Button>
          }
        />
      </View>
    );
  }

  if (join.isError) {
    return (
      <View className="flex-1 bg-background">
        {header}
        <EmptyState
          tone="error"
          icon="cloud-alert-outline"
          title={t('sharedPacks.join.errorTitle')}
          body={t('sharedPacks.join.errorBody')}
          action={
            <Button variant="outlined" onPress={() => join.mutate(token)}>
              <Icon name="refresh" size={18} />
              <Text>{t('sharedPacks.tryAgain')}</Text>
            </Button>
          }
        />
      </View>
    );
  }

  return (
    <View
      className="flex-1 items-center justify-center gap-4 bg-background"
      testID={testIds.sharedPacks.joinScreen}
    >
      {header}
      <ActivityIndicator />
      <Text variant="body" className="text-muted-foreground">
        {t('sharedPacks.join.joining')}
      </Text>
    </View>
  );
}

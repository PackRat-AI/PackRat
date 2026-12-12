import { use$ } from '@legendapp/state/react';
import { Button } from '@packrat/ui/src/button';
import { appAlert } from 'expo-app/app/_layout';
import { Icon } from 'expo-app/components/Icon';
import { type OverflowAction, OverflowMenu } from 'expo-app/components/md3';
import { isAuthed } from 'expo-app/features/auth/store';
import { useDetailedPacks } from 'expo-app/features/packs/hooks/useDetailedPacks';
import { safetyStore } from 'expo-app/features/safety-check-in/store/safetyCheckIn';
import { isTripFinished } from 'expo-app/features/trip-stats/components/TripLogSection';
import { useTripDetailsFromStore } from 'expo-app/features/trips/hooks/useTripDetailsFromStore';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { t } from 'expo-app/lib/i18n';
import { testIds } from 'expo-app/lib/testIds';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { useDeleteTrip } from '../hooks';

/** Trip app bar, like a pack's: Edit one tap away, Find missing gear, Share and Delete behind ⋮. */
export function getTripDetailOptions(id: string) {
  return {
    title: t('trips.tripDetails'),
    headerRight: () => {
      const { colors } = useColorScheme();
      const { t } = useTranslation();
      const router = useRouter();
      const deleteTrip = useDeleteTrip();
      const trip = useTripDetailsFromStore(id);
      const [isDeleting, setIsDeleting] = useState(false);
      const enableSafetyCheckIn = useFeatureFlag('enableSafetyCheckIn');
      const safetyActive = use$(() => Boolean(safetyStore.active.get()[id]));
      const packs = useDetailedPacks();
      const pack = trip?.packId ? packs.find((p) => p.id === trip.packId) : undefined;
      const canFindMissingGear = Boolean(trip && !isTripFinished(trip));

      const findMissingGear = () => {
        // Without a pack the dialog opens on an empty state that says so, as an empty pack's does.
        if (!pack) {
          router.push({ pathname: '/trip/[id]/gap-analysis', params: { id } });
        } else if (isAuthed.peek()) {
          router.push({ pathname: '/pack/[id]/gap-analysis', params: { id: pack.id, tripId: id } });
        } else {
          router.push({
            pathname: '/auth',
            params: { redirectTo: `/trip/${id}`, showSignInCopy: 'true' },
          });
        }
      };

      const handleShare = async () => {
        if (!trip) return;
        try {
          const formatDate = (d?: string) => (d ? new Date(d).toISOString().split('T')[0] : '—');
          const lines: string[] = [trip.name];
          if (trip.location?.name) lines.push(` ${trip.location.name.split(',')[0]}`);
          if (trip.startDate || trip.endDate) {
            lines.push(`${formatDate(trip.startDate)} – ${formatDate(trip.endDate)}`);
          }
          if (trip.description) lines.push(`\n${trip.description}`);
          await Share.share({ message: lines.join('\n') });
        } catch {
          // ignore
        }
      };

      const deleteAndNavigate = async () => {
        if (isDeleting) return;
        setIsDeleting(true);
        try {
          await deleteTrip(id);
          if (router.canGoBack()) {
            router.back();
          } else {
            router.replace('/trips');
          }
        } finally {
          setIsDeleting(false);
        }
      };

      const confirmDelete = () => {
        if (Platform.OS === 'web') {
          if (globalThis.confirm(t('trips.deleteTripConfirmation'))) {
            void deleteAndNavigate();
          }
          return;
        }

        appAlert.current?.alert({
          title: t('trips.deleteTrip'),
          message: t('trips.deleteTripConfirmation'),
          buttons: [
            { text: t('common.cancel'), style: 'cancel' },
            {
              text: t('common.delete'),
              style: 'destructive',
              onPress: () => {
                void deleteAndNavigate();
              },
            },
          ],
        });
      };

      return (
        <View className="flex-row items-center gap-1">
          {enableSafetyCheckIn && safetyActive ? (
            <View
              className="h-10 w-10 items-center justify-center"
              accessible
              accessibilityLabel={t('safetyCheckIn.card.activeLabel')}
              testID={testIds.safetyCheckIn.headerShield}
            >
              <Icon name="shield-check" color={colors.primary} />
            </View>
          ) : null}
          <Button
            testID={testIds.trips.editBtn}
            variant="plain"
            size="icon"
            accessibilityLabel={t('common.edit')}
            onPress={() => router.push({ pathname: '/trip/[id]/edit', params: { id } })}
          >
            <Icon name="pencil-outline" color={colors.grey2} />
          </Button>
          <View className="pr-2">
            <OverflowMenu
              actions={[
                ...(canFindMissingGear
                  ? ([
                      {
                        key: 'findMissingGear',
                        icon: 'bag-checked',
                        title: t('trips.findMissingGear'),
                        onPress: findMissingGear,
                      },
                    ] satisfies OverflowAction[])
                  : []),
                {
                  key: 'share',
                  icon: 'share-variant-outline',
                  title: t('packs.share'),
                  onPress: () => void handleShare(),
                },
                {
                  key: 'delete',
                  icon: 'delete-outline',
                  title: t('common.delete'),
                  destructive: true,
                  onPress: () => {
                    if (!isDeleting) confirmDelete();
                  },
                },
              ]}
              accessibilityLabel={t('common.more')}
              testID={testIds.trips.moreActionsBtn}
            />
          </View>
        </View>
      );
    },
  };
}

import { EmptyState } from 'expo-app/components/md3';
import { FullScreenDialogHeader } from 'expo-app/features/trip-stats/components/DialogParts';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Stack, useRouter } from 'expo-router';
import { View } from 'react-native';

/**
 * Gap analysis opened from a trip with no pack linked: the same full-screen dialog and empty state
 * an empty pack gets, so the entry point stays visible and the screen says what's needed.
 */
export function TripWithoutPackGapAnalysisScreen() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <View className="flex-1 bg-background" testID={testIds.gapAnalysis.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <FullScreenDialogHeader
        title={t('gapAnalysis.title')}
        onClose={() => router.back()}
        closeTestID={testIds.gapAnalysis.close}
      />
      <View testID={testIds.gapAnalysis.noPackState} className="flex-1">
        <EmptyState
          icon="bag-personal-outline"
          title={t('gapAnalysis.noPackTitle')}
          body={t('gapAnalysis.noPackBody')}
        />
      </View>
    </View>
  );
}

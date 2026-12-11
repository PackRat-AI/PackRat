import { getAppBarOptions, TopAppBarLargeTitle, useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { Stack, useRouter } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, SafeAreaView, View } from 'react-native';
import { useWildlifeHistory } from '../hooks/useWildlifeHistory';
import type { WildlifeIdentification } from '../types';

function HistoryItem({ item, onPress }: { item: WildlifeIdentification; onPress: () => void }) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const topResult = item.results[0];
  const date = new Date(item.timestamp).toLocaleDateString();
  const hasResults = item.results.length > 0;

  return (
    <Pressable
      onPress={hasResults ? onPress : undefined}
      className="mx-4 mb-3 bg-card border border-border rounded-xl p-4"
      style={({ pressed }) => ({ opacity: pressed && hasResults ? 0.7 : 1 })}
    >
      <View className="flex-row items-center justify-between">
        <View className="flex-1 mr-2">
          {topResult ? (
            <>
              <Text className="text-base font-semibold text-foreground">
                {topResult.species.commonName}
              </Text>
              <Text className="text-sm italic text-muted-foreground">
                {topResult.species.scientificName}
              </Text>
            </>
          ) : (
            <Text className="text-base text-muted-foreground">{t('wildlife.unknownSpecies')}</Text>
          )}
          <Text className="text-xs text-muted-foreground mt-1">{date}</Text>
        </View>
        {hasResults && <Icon name="chevron-right" size={17} color={colors.grey} />}
      </View>
    </Pressable>
  );
}

export function WildlifeScreen() {
  const router = useRouter();
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const { historyState } = useWildlifeHistory();
  const appBarScroll = useTopAppBarScroll();

  const history = historyState.state === 'hasData' ? historyState.data : [];
  const isLoading = historyState.state === 'loading';
  const hasError = historyState.state === 'hasError';

  const handleIdentify = () => {
    router.push('/wildlife/identify');
  };

  const handleHistoryItemPress = (item: WildlifeIdentification) => {
    router.push({
      pathname: '/wildlife/[id]',
      params: { id: item.id },
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      <Stack.Screen
        options={{
          ...getAppBarOptions(),
          title: t('wildlife.wildlife'),
        }}
      />
      <FlatList
        data={hasError || isLoading ? [] : history}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <HistoryItem item={item} onPress={() => handleHistoryItemPress(item)} />
        )}
        {...appBarScroll}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
        contentInsetAdjustmentBehavior="automatic"
        ListHeaderComponent={
          <>
            <TopAppBarLargeTitle title={t('wildlife.wildlife')} />
            <View className="px-4 mb-4">
              <Button
                onPress={handleIdentify}
                icon="camera-outline"
                className="w-full"
                label={t('wildlife.identifySpecies')}
              />
            </View>
            {!isLoading && !hasError && history.length > 0 ? (
              <Text className="px-4 pb-2 text-sm font-medium text-muted-foreground uppercase tracking-wide">
                {t('wildlife.recentIdentifications')}
              </Text>
            ) : null}
          </>
        }
        ListEmptyComponent={
          isLoading ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : hasError ? (
            <View className="flex-1 items-center justify-center px-8">
              <Text className="text-center text-destructive text-base" wrap>
                {t('wildlife.historyLoadError')}
              </Text>
            </View>
          ) : (
            <View className="flex-1 items-center justify-center px-8">
              <View className="bg-primary/10 rounded-full p-6 mb-4">
                <Icon name="eye" size={48} color={colors.primary} />
              </View>
              <Text className="text-xl font-semibold text-center mb-2">
                {t('wildlife.noIdentifications')}
              </Text>
              <Text className="text-center text-muted-foreground text-base" wrap>
                {t('wildlife.noIdentificationsDescription')}
              </Text>
            </View>
          )
        }
      />
    </SafeAreaView>
  );
}

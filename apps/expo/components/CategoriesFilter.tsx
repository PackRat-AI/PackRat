import { Ionicons } from '@expo/vector-icons';
import { Text } from '@packrat/ui/src/text';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { decodeHtmlEntities } from 'expo-app/lib/utils/decodeHtmlEntities';
import { ScrollView, TouchableOpacity, View } from 'react-native';

export function CategoriesFilter({
  activeFilter,
  onFilter,
  data,
  error,
  retry,
  className,
}: {
  activeFilter: string;
  onFilter: (filter: string) => void;
  data: string[] | undefined;
  error?: Error | null;
  retry?: (() => void) | undefined;
  className?: string;
}) {
  const { t } = useTranslation();

  const renderFilterChip = (filter: string) => (
    <TouchableOpacity
      key={filter}
      onPress={() => onFilter(filter)}
      className={`h-8 justify-center rounded-lg border px-4 ${activeFilter === filter ? 'border-transparent bg-secondary' : 'border-border'}`}
    >
      <Text
        className={`text-sm font-medium ${
          activeFilter === filter ? 'text-secondary-foreground' : 'text-muted-foreground'
        }`}
      >
        {decodeHtmlEntities(filter)}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View className={className}>
      {error ? (
        <View className="mx-4 rounded-lg bg-destructive/10 dark:bg-destructive/20 p-2">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Ionicons name="alert-circle" size={16} color="#ef4444" />
              <Text className="text-sm text-destructive">{t('catalog.failedToLoad')}</Text>
            </View>
            {retry && (
              <TouchableOpacity
                onPress={retry}
                className="ml-2 rounded px-2 py-1 bg-destructive/20"
              >
                <Text className="text-xs text-destructive font-medium">{t('common.retry')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : (
        // Chips run edge to edge and scroll under the screen margin; only their content is inset.
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4"
        >
          {!data
            ? Array.from({ length: 10 }).map((_, i) => (
                <View key={i} className="h-8 w-20 rounded-lg bg-neutral-300 dark:bg-neutral-600" />
              ))
            : data.map(renderFilterChip)}
        </ScrollView>
      )}
    </View>
  );
}

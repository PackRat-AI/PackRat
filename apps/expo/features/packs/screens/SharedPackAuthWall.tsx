import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { usePathname, useRouter } from 'expo-router';
import { View } from 'react-native';

/** What a signed-out visitor sees when they open a shared pack link. */
export function SharedPackAuthWall() {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const router = useRouter();
  const pathname = usePathname();
  return (
    <View className="flex-1 items-center justify-center gap-3 bg-background px-8">
      <Icon name="bag-personal-outline" size={56} color={colors.grey} />
      <Text className="text-center text-xl font-medium">{t('packs.sharedAuthTitle')}</Text>
      <Text className="text-center text-muted-foreground" wrap>
        {t('packs.sharedAuthBody')}
      </Text>
      <Button
        className="mt-2"
        onPress={() => router.push({ pathname: '/auth', params: { redirectTo: pathname } })}
        testID={testIds.packs.sharedSignInBtn}
      >
        <Text className="font-medium text-primary-foreground">{t('packs.sharedAuthSignIn')}</Text>
      </Button>
    </View>
  );
}

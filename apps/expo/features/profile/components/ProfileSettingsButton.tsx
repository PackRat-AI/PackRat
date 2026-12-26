import { Icon } from 'expo-app/components/Icon';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { Link } from 'expo-router';
import { Pressable } from 'react-native';

/** The gear in the profile's top app bar, the way into Settings for guests and members alike. */
export function ProfileSettingsButton() {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  return (
    <Link href="/settings" asChild>
      <Pressable
        testID={testIds.profile.settingsBtn}
        accessibilityRole="button"
        accessibilityLabel={t('profile.settings')}
        android_ripple={{ color: colors.grey5, borderless: true, radius: 24 }}
        className="h-12 w-12 items-center justify-center"
      >
        <Icon name="cog-outline" size={24} color={colors.foreground} />
      </Pressable>
    </Link>
  );
}

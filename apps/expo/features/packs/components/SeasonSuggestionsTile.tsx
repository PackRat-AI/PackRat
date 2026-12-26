import { Icon } from 'expo-app/components/Icon';
import { HomeRow } from 'expo-app/features/home/components/HomeRow';
import { useSeasonSuggestionsPrefs } from 'expo-app/features/packs/atoms/seasonSuggestionsAtoms';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useRouter } from 'expo-router';
import { useHasMinimumInventory } from '../hooks/useHasMinimumInventory';

export function SeasonSuggestionsTile() {
  const { t } = useTranslation();
  const router = useRouter();
  const { hasMinimumItems } = useHasMinimumInventory(20);
  const { opened, setOpened } = useSeasonSuggestionsPrefs();
  if (!hasMinimumItems) return null;
  return (
    <HomeRow
      title={t('packs.seasonSuggestions')}
      subtitle={t('home.rowSubtitles.seasonSuggestions')}
      iconElement={
        <Icon
          name="leaf"
          namingScheme="sfSymbol"
          materialIcon={{ type: 'MaterialIcons', name: 'eco' }}
          size={18}
          color="white"
        />
      }
      iconClassName="bg-emerald-500"
      iconDot={!opened}
      onPress={() => {
        setOpened(true);
        router.push('/season-suggestions');
      }}
    />
  );
}

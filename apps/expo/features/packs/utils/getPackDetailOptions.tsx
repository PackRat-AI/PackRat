import { t } from 'expo-app/lib/i18n';

/** The pack screen sets its own app bar actions; the route only supplies the title. */
export function getPackDetailOptions(_id: string) {
  return { title: t('packs.packDetails') };
}

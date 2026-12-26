import { TOP_APP_BAR_SCREEN_OPTIONS } from '@packrat/ui/src/app-bar';
import { Stack } from 'expo-router';

export default function TabStackLayout() {
  return <Stack screenOptions={TOP_APP_BAR_SCREEN_OPTIONS} />;
}

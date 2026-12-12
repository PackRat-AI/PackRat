import { TOP_APP_BAR_SCREEN_OPTIONS } from '@packrat/ui/src/app-bar';
import { Stack } from 'expo-router';

/**
 * Trail conditions stack: the searchable feed, a report's detail, a trail's page, and the submit
 * form.
 *
 * Mirrors the Swift app's navigation, where `TrailConditionsListView` pushes
 * `TrailConditionDetailView` and presents `SubmitTrailConditionView` as a sheet.
 *
 * Submit is a `modal` rather than a `formSheet`: on Android a form sheet renders no native
 * header, and the header is where Cancel and Submit belong — matching the Swift form's toolbar.
 */
export default function TrailConditionsLayout() {
  return (
    <Stack screenOptions={{ ...TOP_APP_BAR_SCREEN_OPTIONS, title: '' }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[reportId]" />
      <Stack.Screen name="trail/[trailId]" />
      <Stack.Screen
        name="submit"
        options={{
          presentation: 'modal',
          animation: 'slide_from_bottom',
        }}
      />
    </Stack>
  );
}

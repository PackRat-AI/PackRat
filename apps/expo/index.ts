// Must stay first: moves local data between accounts before any store loads it.
import 'expo-app/lib/applyPartitionJournal';
import 'expo-router/entry';
import { isFunction } from '@packrat/guards';
import { TRIP_COMMAND_TASK, type TripCommandTaskData } from 'expo-app/modules/trip-actions';
import { AppRegistry, Platform } from 'react-native';

// Gemini and other assistants run trip commands through this, with PackRat on screen or not.
// Loaded on first use, so it adds nothing to a normal launch. Android-only: react-native-web
// does not implement AppRegistry.registerHeadlessTask.
if (Platform.OS === 'android' && isFunction(AppRegistry.registerHeadlessTask)) {
  AppRegistry.registerHeadlessTask(TRIP_COMMAND_TASK, () => async (data: TripCommandTaskData) => {
    const { runAssistantCommandTask } = await import(
      'expo-app/features/voice-commands/lib/assistantCommands'
    );
    await runAssistantCommandTask(data);
  });
}

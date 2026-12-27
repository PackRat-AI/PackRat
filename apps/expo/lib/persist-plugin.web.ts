import { ObservablePersistAsyncStorage } from '@legendapp/state/persist-plugins/async-storage';
import AsyncStorage from 'expo-app/lib/asyncStorage';

// On web, the expo-sqlite persist plugin requires SharedArrayBuffer (COEP/COOP
// headers). Use the AsyncStorage plugin instead, which falls through to our
// localStorage-backed mock via the metro web stub.
//
// The AsyncStorage plugin reads a table that was never saved as `{}`, where the
// native SQLite plugin returns the store's own initial value. For `userStore`
// that turned "nobody signed in" (`null`) into a user with no id, so a fresh web
// session looked like another account's and was signed out at launch. Missing
// tables return the initial value here, matching native.
class WebPersistPlugin extends ObservablePersistAsyncStorage {
  override getTable(table: string, init: object) {
    let isSaved = false;
    try {
      isSaved = typeof window !== 'undefined' && window.localStorage.getItem(table) !== null;
    } catch {
      // Storage blocked by browser policy (SecurityError): treat the table as never saved.
      return init;
    }
    return isSaved ? super.getTable(table, init) : init;
  }
}

export const persistPlugin = new WebPersistPlugin({ AsyncStorage });

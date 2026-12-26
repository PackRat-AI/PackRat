import type { Observable, ObservableSyncState } from '@legendapp/state';
import { userSyncState } from 'expo-app/features/auth/store';
import {
  packTemplateItemsSyncState,
  packTemplatesSyncState,
} from 'expo-app/features/pack-templates/store';
import { packItemsSyncState, packsSyncState } from 'expo-app/features/packs/store';
import { packWeigthHistorySyncState } from 'expo-app/features/packs/store/packWeightHistory';
import { tripStatsEntriesSyncState } from 'expo-app/features/trip-stats/store/entries';
import { tripGoalsSyncState } from 'expo-app/features/trip-stats/store/goals';
import { tripStatsSettingsSyncState } from 'expo-app/features/trip-stats/store/settings';
import { tripsSyncState } from 'expo-app/features/trips/store/trips';

/** Every store whose changes are saved to the hiker's account. */
export const ACCOUNT_SYNC_STATES: readonly Observable<ObservableSyncState>[] = Object.freeze([
  userSyncState,
  packItemsSyncState,
  packsSyncState,
  packWeigthHistorySyncState,
  packTemplatesSyncState,
  packTemplateItemsSyncState,
  tripsSyncState,
  tripGoalsSyncState,
  tripStatsEntriesSyncState,
  tripStatsSettingsSyncState,
]);

const hasPendingChanges = (syncState: Observable<ObservableSyncState>): boolean =>
  Object.keys(syncState.getPendingChanges() || {}).length !== 0;

export function hasUnsyncedChanges() {
  return ACCOUNT_SYNC_STATES.some(hasPendingChanges);
}

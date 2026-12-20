import { observable, syncState } from '@legendapp/state';
import { syncObservable } from '@legendapp/state/sync';
import { syncedCrud } from '@legendapp/state/sync-plugins/crud';
import { TripSchema } from '@packrat/schemas/trips';
import { canSync } from 'expo-app/features/auth/store';
import { apiClient } from 'expo-app/lib/api/packrat';
import { persistPlugin } from 'expo-app/lib/persist-plugin';
import { reconcileFullList, withLocalAck } from 'expo-app/lib/utils/reconcileFullList';
import type { TripInStore } from '../types';
import { restoreTripDateStrings } from '../utils/tripStoreDates';

export const tripsStore = observable<Record<string, TripInStore>>({});

const listTrips = async () => {
  const listedAt = Date.now();
  const { data, error } = await apiClient.trips.get({ query: { includePublic: 0 } });
  if (error) throw new Error(`Failed to list trips: ${error.value}`);
  const remote = TripSchema.array().parse(data);
  return reconcileFullList({ store: tripsStore, remote, listedAt });
};

const createTrip = async (tripData: TripInStore) => {
  const { data, error } = await apiClient.trips.post({
    id: tripData.id,
    name: tripData.name,
    location: tripData.location ?? null,
    description: tripData.description ?? null,
    notes: tripData.notes ?? null,
    packId: tripData.packId ?? null,
    trailId: tripData.trailId ?? null,
    trailName: tripData.trailName ?? null,
    activity: tripData.activity ?? null,
    startDate: tripData.startDate ?? null,
    endDate: tripData.endDate ?? null,
    log: tripData.log ?? null,
    checklist: tripData.checklist ?? null,
    ...(tripData.excludedFromStats !== undefined
      ? { excludedFromStats: tripData.excludedFromStats }
      : {}),
    ...(tripData.weatherAlerts !== undefined ? { weatherAlerts: tripData.weatherAlerts } : {}),
    localCreatedAt: tripData.localCreatedAt ?? new Date().toISOString(),
    localUpdatedAt: tripData.localUpdatedAt ?? new Date().toISOString(),
  });
  if (error) throw new Error(`Failed to create trip: ${error.value}`);
  return withLocalAck(TripSchema.parse(data));
};

const updateTrip = async ({ id, ...data }: Partial<TripInStore>) => {
  const { data: result, error } = await apiClient.trips({ tripId: String(id) }).put({
    ...(data.name !== undefined ? { name: data.name } : {}),
    ...(data.location !== undefined ? { location: data.location } : {}),
    ...(data.description !== undefined ? { description: data.description ?? null } : {}),
    ...(data.notes !== undefined ? { notes: data.notes ?? null } : {}),
    ...(data.packId !== undefined ? { packId: data.packId ?? null } : {}),
    ...(data.trailId !== undefined ? { trailId: data.trailId ?? null } : {}),
    ...(data.trailName !== undefined ? { trailName: data.trailName ?? null } : {}),
    ...(data.activity !== undefined ? { activity: data.activity ?? null } : {}),
    ...(data.startDate !== undefined ? { startDate: data.startDate ?? null } : {}),
    ...(data.endDate !== undefined ? { endDate: data.endDate ?? null } : {}),
    ...(data.log !== undefined ? { log: data.log ?? null } : {}),
    ...(data.checklist !== undefined ? { checklist: data.checklist ?? null } : {}),
    ...(data.excludedFromStats !== undefined ? { excludedFromStats: data.excludedFromStats } : {}),
    ...(data.weatherAlerts !== undefined ? { weatherAlerts: data.weatherAlerts } : {}),
    ...(data.status !== undefined ? { status: data.status } : {}),
    ...(data.startedAt !== undefined ? { startedAt: data.startedAt ?? null } : {}),
    ...(data.completedAt !== undefined ? { completedAt: data.completedAt ?? null } : {}),
    ...(data.plannedRoute !== undefined ? { plannedRoute: data.plannedRoute ?? null } : {}),
    ...(data.localUpdatedAt ? { localUpdatedAt: data.localUpdatedAt } : {}),
    ...(data.deleted !== undefined ? { deleted: data.deleted } : {}),
  });
  if (error) throw new Error(`Failed to update trip: ${error.value}`);
  return TripSchema.parse(result);
};

syncObservable(
  tripsStore,
  syncedCrud({
    fieldUpdatedAt: 'updatedAt',
    fieldCreatedAt: 'createdAt',
    fieldDeleted: 'deleted',
    mode: 'merge',
    persist: {
      plugin: persistPlugin,
      retrySync: true,
      name: 'trips',
      transform: { load: restoreTripDateStrings },
    },
    waitFor: canSync,
    waitForSet: canSync,
    retry: {
      infinite: true,
      backoff: 'exponential',
      maxDelay: 30000,
    },
    list: listTrips,
    create: createTrip,
    update: updateTrip,
    changesSince: 'last-sync',
    subscribe: ({ refresh }) => {
      const intervalId = setInterval(() => {
        refresh();
      }, 30000);
      return () => clearInterval(intervalId);
    },
  }),
);

// Sync state export
export const tripsSyncState = syncState(tripsStore);

export type TripsStore = typeof tripsStore;

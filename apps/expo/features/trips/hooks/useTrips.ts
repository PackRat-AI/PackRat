import { use$ } from '@legendapp/state/react';
import { tripsStore } from '../store/trips';
import { tripRecencyTime } from '../utils/tripRecency';

export function useTrips() {
  const trips = use$(() => {
    const tripsArray = Object.values(tripsStore.get());

    return tripsArray
      .filter((trip) => trip.deleted === false)
      .sort((a, b) => tripRecencyTime(b) - tripRecencyTime(a));
  });

  return trips;
}

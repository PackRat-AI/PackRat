import { observable, syncState } from '@legendapp/state';
import { syncObservable } from '@legendapp/state/sync';
import { isEqual } from '@packrat/guards';
import * as Sentry from '@sentry/react-native';
import { persistPlugin } from 'expo-app/lib/persist-plugin';
import { nanoid } from 'nanoid';
import { listContacts, performOperation, SafetyApiError } from '../lib/safetyApi';
import { scheduleSafetyNotifications } from '../lib/safetyNotifications';
import type { PendingSafetyOperation, SafetyLocationFix } from '../types';
import {
  confirmStart,
  dropRefused,
  EMPTY_SAFETY_STATE,
  isRetryable,
  overlayContacts,
  recordTrackPoints,
  type SafetyState,
} from '../utils/safetyQueue';

/**
 * Emergency contacts, active check-ins and the queue of writes waiting for signal, persisted on
 * the device so a check-in survives the app being killed on the trail.
 */
export const safetyStore = observable<SafetyState>({ ...EMPTY_SAFETY_STATE });

syncObservable(safetyStore, {
  persist: { plugin: persistPlugin, name: 'safetyCheckIn' },
});

export const safetySyncState = syncState(safetyStore);

/**
 * True while queued writes are held back because the last send couldn't reach the server. The
 * card only mentions waiting updates then, so a queue that is draining normally stays quiet.
 */
export const safetySendBlocked = observable(false);

/** Applies a pure transition from `utils/safetyQueue`. */
export function updateSafety(transition: (state: SafetyState) => SafetyState): void {
  safetyStore.set(transition(safetyStore.peek()));
}

/** Queues background positions for every check-in that allowed tracking, then tries to send. */
export function addTrackPoints(fixes: readonly SafetyLocationFix[]): void {
  updateSafety((state) => recordTrackPoints({ state, fixes, makeId: nanoid }));
  void flushSafetyQueue();
}

let flushing: Promise<void> | null = null;

/** The write being sent right now, so removing a contact can tell whether its add left. */
let sending: PendingSafetyOperation | null = null;

export function sendingOperation(): PendingSafetyOperation | null {
  return sending;
}

/**
 * Refreshes the contact list from the server, keeping changes still waiting for signal on top.
 * Offline, the cached list stays so a check-in can still start.
 */
export async function loadContacts(): Promise<void> {
  try {
    const server = await listContacts();
    updateSafety((state) => ({
      ...state,
      contacts: overlayContacts({
        contacts: server,
        queue: state.queue,
        now: new Date().toISOString(),
      }),
    }));
  } catch (error) {
    if (!(error instanceof SafetyApiError) || error.httpStatus != null) {
      Sentry.captureException(error, {
        tags: { feature: 'safetyCheckIn', action: 'loadContacts' },
      });
    }
  }
}

/** How long one queued write may take before the run gives up and waits for the next retry. */
const SEND_TIMEOUT_MS = 30_000;

/**
 * A request on a dropping connection can stay pending forever, and every later flush shares the
 * run it is stuck in, so the queue would never drain. Timing out counts as no signal: the write
 * stays queued and is sent again on the next retry.
 */
function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new SafetyApiError({ message: 'Request timed out', httpStatus: null })),
      SEND_TIMEOUT_MS,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Replays queued writes in order. Stops at the first that fails for lack of signal so later
 * writes can't overtake it; a write the server refuses outright is dropped so it can't block the
 * queue forever. Concurrent calls share one run.
 */
export function flushSafetyQueue(): Promise<void> {
  flushing ??= drain().finally(() => {
    flushing = null;
  });
  return flushing;
}

async function drain(): Promise<void> {
  for (;;) {
    const operation = safetyStore.queue.peek()[0];
    if (!operation) {
      safetySendBlocked.set(false);
      return;
    }
    sending = operation;
    try {
      const remote = await withTimeout(performOperation(operation));
      safetySendBlocked.set(false);
      updateSafety((state) => {
        // Ending a check-in can prune queued track points mid-send, so remove the operation
        // just sent by value rather than assuming it is still at the head.
        const index = state.queue.findIndex((op) => isEqual(op, operation));
        const next =
          index === -1 ? state : { ...state, queue: state.queue.filter((_, i) => i !== index) };
        return operation.kind === 'start' && remote
          ? confirmStart({ state: next, tripId: operation.tripId, remote })
          : next;
      });
      if (operation.kind === 'start') {
        // The contacts now know, so the "alert sent" notice can be scheduled.
        const checkIn = safetyStore.active.peek()[operation.tripId];
        if (checkIn?.id === operation.checkInId) void scheduleSafetyNotifications(checkIn);
      }
    } catch (error) {
      const httpStatus = error instanceof SafetyApiError ? error.httpStatus : null;
      if (isRetryable(httpStatus)) {
        safetySendBlocked.set(true);
        return;
      }
      Sentry.captureException(error, {
        tags: { feature: 'safetyCheckIn', action: `flush.${operation.kind}` },
        extra: {
          checkInId: operation.checkInId,
          contactId: 'contactId' in operation ? operation.contactId : null,
          httpStatus,
        },
      });
      updateSafety((state) =>
        dropRefused({
          state,
          errorMessage: error instanceof Error ? error.message : String(error),
        }),
      );
      // The list showed a contact change the server refused; take the server's word for it.
      if ('contactId' in operation) void loadContacts();
    } finally {
      sending = null;
    }
  }
}

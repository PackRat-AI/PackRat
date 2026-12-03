import * as Sentry from '@sentry/react-native';
import { nanoid } from 'nanoid';
import {
  flushSafetyQueue,
  safetyStore,
  sendingOperation,
  updateSafety,
} from '../store/safetyCheckIn';
import type {
  EmergencyContact,
  IdentifyingGearItem,
  PendingContactOperation,
  SafetyCheckInOutcome,
  SafetyLocationFix,
} from '../types';
import {
  EMPTY_SAFETY_STATE,
  endCheckIn,
  extendCheckIn,
  hasTrackingCheckIn,
  queueContactWrite,
  reconcileRemote,
  recordCheckIn,
  startCheckIn,
} from '../utils/safetyQueue';
import { startTracking, stopTracking } from './locationTracking';
import * as api from './safetyApi';
import {
  cancelAllSafetyNotifications,
  cancelSafetyNotifications,
  scheduleSafetyNotifications,
} from './safetyNotifications';

/** Ids the server accepts, generated here so a write replayed after a lost reply is idempotent. */
const newId = () => nanoid(24);

// ── Contacts ──────────────────────────────────────────────────────────────

export { loadContacts } from '../store/safetyCheckIn';

/** Saves a contact on the phone at once; the write is sent when there is signal. */
export function saveContact({
  id,
  name,
  email,
  phone,
  isDefault,
}: {
  /** Absent for a new contact. */
  id?: string;
  name: string;
  email: string;
  phone: string | null;
  isDefault: boolean;
}): void {
  Sentry.addBreadcrumb({
    category: 'safetyCheckIn',
    message: id ? 'Updating emergency contact' : 'Adding emergency contact',
    level: 'info',
  });
  const contactId = id ?? newId();
  const operation: PendingContactOperation = id
    ? {
        kind: 'updateContact',
        checkInId: null,
        contactId,
        request: { name, email, phone, isDefault },
      }
    : {
        kind: 'addContact',
        checkInId: null,
        contactId,
        request: {
          id: contactId,
          name,
          email,
          phone,
          // The first contact is the default, so every trip has someone preselected.
          isDefault: isDefault || safetyStore.contacts.peek().length === 0,
        },
      };
  updateSafety((state) =>
    queueContactWrite({
      state,
      operation,
      sending: sendingOperation(),
      now: new Date().toISOString(),
    }),
  );
  void flushSafetyQueue();
}

export function removeContact(id: string): void {
  updateSafety((state) =>
    queueContactWrite({
      state,
      operation: { kind: 'deleteContact', checkInId: null, contactId: id },
      sending: sendingOperation(),
      now: new Date().toISOString(),
    }),
  );
  void flushSafetyQueue();
}

// ── Check-in lifecycle ────────────────────────────────────────────────────

export function startSafetyCheckIn(input: {
  tripId: string;
  tripName: string;
  contacts: readonly EmergencyContact[];
  expectedReturnAt: Date;
  graceMinutes: number;
  gear: readonly IdentifyingGearItem[];
  trackingEnabled: boolean;
}): void {
  Sentry.addBreadcrumb({
    category: 'safetyCheckIn',
    message: 'Check-in started',
    level: 'info',
    data: { tripId: input.tripId, trackingEnabled: input.trackingEnabled },
  });
  const { state, checkIn } = startCheckIn({
    ...input,
    state: safetyStore.peek(),
    id: newId(),
    now: new Date(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  safetyStore.set(state);
  void scheduleSafetyNotifications(checkIn);
  if (input.trackingEnabled) void startTracking();
  void flushSafetyQueue();
}

export function recordSafetyCheckIn({
  tripId,
  fix,
  note,
}: {
  tripId: string;
  fix: SafetyLocationFix;
  note: string;
}): void {
  updateSafety((state) => recordCheckIn({ state, tripId, id: newId(), fix, note }));
  void flushSafetyQueue();
}

export function extendSafetyCheckIn({ tripId, to }: { tripId: string; to: Date }): void {
  const { state, checkIn } = extendCheckIn({
    state: safetyStore.peek(),
    tripId,
    expectedReturnAt: to,
  });
  safetyStore.set(state);
  if (checkIn) void scheduleSafetyNotifications(checkIn);
  void flushSafetyQueue();
}

/**
 * I'm Safe (`safe`) or called off (`cancel`). The check-in leaves the phone at once; the server
 * hears about it as soon as there's signal.
 */
export function endSafetyCheckIn({
  tripId,
  outcome,
}: {
  tripId: string;
  outcome: SafetyCheckInOutcome;
}): void {
  const { state, ended } = endCheckIn({
    state: safetyStore.peek(),
    tripId,
    outcome,
    endedAt: new Date(),
  });
  safetyStore.set(state);
  if (ended) void cancelSafetyNotifications(ended.id);
  if (!hasTrackingCheckIn(state)) void stopTracking();
  void flushSafetyQueue();
}

/**
 * Pulls the server's view of a trip's check-in, e.g. whether the overdue alert has gone out, or a
 * check-in started on another device. Quiet offline.
 */
export async function refreshSafetyCheckIn({
  tripId,
  tripName,
}: {
  tripId: string;
  tripName: string;
}): Promise<void> {
  await flushSafetyQueue();
  let remote: Awaited<ReturnType<typeof api.fetchActiveCheckIn>>;
  try {
    remote = await api.fetchActiveCheckIn(tripId);
  } catch {
    return;
  }
  const before = safetyStore.active.peek()[tripId];
  const { state, removed } = reconcileRemote({
    state: safetyStore.peek(),
    tripId,
    tripName,
    remote,
  });
  safetyStore.set(state);
  if (removed) void cancelSafetyNotifications(removed.id);
  const after = state.active[tripId];
  if (after && !before) {
    void scheduleSafetyNotifications(after);
    if (after.trackingEnabled) void startTracking();
  }
  if (!hasTrackingCheckIn(state)) void stopTracking();
}

/** Clears everything on sign-out. */
export async function resetSafetyCheckIn(): Promise<void> {
  safetyStore.set({ ...EMPTY_SAFETY_STATE });
  await Promise.all([stopTracking(), cancelAllSafetyNotifications()]);
}

import type { SafetyCheckIn } from '@packrat/schemas/safetyCheckIn';
import { describe, expect, it } from 'vitest';
import type { EmergencyContact, PendingContactOperation, SafetyLocationFix } from '../../types';
import {
  applyContactOperation,
  confirmStart,
  dropRefused,
  EMPTY_SAFETY_STATE,
  endCheckIn,
  extendCheckIn,
  hasTrackingCheckIn,
  isRetryable,
  markContactAddAttempted,
  overlayContacts,
  pendingCount,
  queueContactWrite,
  reconcileRemote,
  recordCheckIn,
  recordTrackPoints,
  type SafetyState,
  settleContactAdds,
  startCheckIn,
  waitingContactIds,
} from '../safetyQueue';

const mom: EmergencyContact = {
  id: 'c1',
  name: 'Mom',
  phone: null,
  email: 'mom@example.com',
  isDefault: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const now = new Date('2026-09-12T15:00:00.000Z');
const fix: SafetyLocationFix = {
  latitude: 47.5,
  longitude: -120.8,
  accuracy: 12,
  recordedAt: new Date('2026-09-12T18:00:00.000Z'),
  placeName: ' Colchuck Lake ',
};

function started({ tracking = false, id = 'ci1' }: { tracking?: boolean; id?: string } = {}) {
  return startCheckIn({
    state: EMPTY_SAFETY_STATE,
    id,
    tripId: 't1',
    tripName: 'Enchantments',
    contacts: [mom],
    expectedReturnAt: new Date('2026-09-14T02:00:00.000Z'),
    graceMinutes: 120,
    gear: [
      { name: ' tent ', note: 'orange' },
      { name: '', note: null },
    ],
    trackingEnabled: tracking,
    now,
    timeZone: 'America/Los_Angeles',
  }).state;
}

function remote(overrides: Partial<SafetyCheckIn> = {}): SafetyCheckIn {
  return {
    id: 'ci1',
    tripId: 't1',
    status: 'active',
    shareUrl: 'https://api.example.com/api/safety/token',
    expectedReturnAt: '2026-09-14T02:00:00.000Z',
    graceMinutes: 120,
    overdueAt: '2026-09-14T04:00:00.000Z',
    identifyingGear: [],
    trackingEnabled: true,
    startedAt: now.toISOString(),
    overdueAlertSentAt: null,
    endedAt: null,
    contacts: [{ contactId: 'c1', name: 'Mom' }],
    lastLocation: null,
    ...overrides,
  };
}

function confirmed(state: SafetyState): SafetyState {
  return { ...confirmStart({ state, tripId: 't1', remote: remote() }), queue: [] };
}

describe('startCheckIn', () => {
  it('shows the check-in at once and queues the start with clean gear', () => {
    const state = started();
    expect(state.active.t1).toMatchObject({
      id: 'ci1',
      contactNames: ['Mom'],
      expectedReturnAt: '2026-09-14T02:00:00.000Z',
      startedAt: now.toISOString(),
    });
    expect(state.queue).toEqual([
      {
        kind: 'start',
        tripId: 't1',
        checkInId: 'ci1',
        request: {
          id: 'ci1',
          contactIds: ['c1'],
          expectedReturnAt: '2026-09-14T02:00:00.000Z',
          graceMinutes: 120,
          identifyingGear: [{ name: 'tent', note: 'orange' }],
          trackingEnabled: false,
          startedAt: now.toISOString(),
          timeZone: 'America/Los_Angeles',
        },
      },
    ]);
  });
});

describe('recordCheckIn', () => {
  it('queues the position with a trimmed note and place', () => {
    const state = recordCheckIn({ state: started(), tripId: 't1', id: 'l1', fix, note: ' ok ' });
    expect(state.active.t1?.lastCheckInAt).toBe('2026-09-12T18:00:00.000Z');
    expect(state.queue.at(-1)).toEqual({
      kind: 'locations',
      checkInId: 'ci1',
      locations: [
        {
          id: 'l1',
          kind: 'check_in',
          latitude: 47.5,
          longitude: -120.8,
          accuracyMeters: 12,
          placeName: 'Colchuck Lake',
          note: 'ok',
          recordedAt: '2026-09-12T18:00:00.000Z',
        },
      ],
    });
  });

  it('stores a blank note as none', () => {
    const state = recordCheckIn({
      state: started(),
      tripId: 't1',
      id: 'l1',
      fix: { ...fix, placeName: null },
      note: '  ',
    });
    const last = state.queue.at(-1);
    expect(last?.kind === 'locations' && last.locations[0]).toMatchObject({
      note: null,
      placeName: null,
    });
  });

  it('ignores a trip with no check-in', () => {
    const state = started();
    expect(recordCheckIn({ state, tripId: 'other', id: 'l1', fix })).toBe(state);
  });
});

describe('recordTrackPoints', () => {
  it('queues track points only for check-ins that allowed tracking', () => {
    let n = 0;
    const tracking = recordTrackPoints({
      state: started({ tracking: true }),
      fixes: [fix],
      makeId: () => `p${++n}`,
    });
    expect(tracking.queue.at(-1)).toMatchObject({
      kind: 'locations',
      checkInId: 'ci1',
      locations: [{ id: 'p1', kind: 'track', placeName: null, note: null }],
    });

    const notTracking = started();
    expect(recordTrackPoints({ state: notTracking, fixes: [fix], makeId: () => 'x' })).toBe(
      notTracking,
    );
  });

  it('does nothing with no fixes', () => {
    const state = started({ tracking: true });
    expect(recordTrackPoints({ state, fixes: [], makeId: () => 'x' })).toBe(state);
  });
});

describe('extendCheckIn', () => {
  it('moves the return time and queues it', () => {
    const later = new Date('2026-09-14T05:00:00.000Z');
    const { state, checkIn } = extendCheckIn({
      state: started(),
      tripId: 't1',
      expectedReturnAt: later,
    });
    expect(checkIn?.expectedReturnAt).toBe(later.toISOString());
    expect(state.queue.at(-1)).toEqual({
      kind: 'extend',
      checkInId: 'ci1',
      expectedReturnAt: later.toISOString(),
    });
  });

  it('ignores a trip with no check-in', () => {
    const state = started();
    expect(extendCheckIn({ state, tripId: 'x', expectedReturnAt: now })).toEqual({
      state,
      checkIn: null,
    });
  });
});

describe('endCheckIn', () => {
  it('drops unsent track points but keeps manual check-ins, then queues the end', () => {
    let state = confirmed(started({ tracking: true }));
    state = recordTrackPoints({ state, fixes: [fix], makeId: () => 'p1' });
    state = recordCheckIn({ state, tripId: 't1', id: 'l1', fix });
    const result = endCheckIn({ state, tripId: 't1', outcome: 'safe', endedAt: now });
    expect(result.ended?.id).toBe('ci1');
    expect(result.state.active).toEqual({});
    expect(result.state.queue.map((op) => op.kind)).toEqual(['locations', 'end']);
    expect(result.state.queue.at(-1)).toEqual({
      kind: 'end',
      checkInId: 'ci1',
      outcome: 'safe',
      endedAt: now.toISOString(),
    });
  });

  it('queues an end behind a start still waiting for signal', () => {
    const result = endCheckIn({ state: started(), tripId: 't1', outcome: 'cancel', endedAt: now });
    expect(result.state.queue.map((op) => op.kind)).toEqual(['start', 'end']);
  });

  it('sends nothing for a check-in the server never heard of', () => {
    const state = dropRefused({ state: started(), errorMessage: 'nope' });
    const result = endCheckIn({ state, tripId: 't1', outcome: 'cancel', endedAt: now });
    expect(result.state).toEqual({ ...state, active: {} });
  });

  it('ignores a trip with no check-in', () => {
    const state = started();
    expect(endCheckIn({ state, tripId: 'x', outcome: 'safe', endedAt: now })).toEqual({
      state,
      ended: null,
    });
  });
});

describe('confirmStart', () => {
  it('records the share link and contact names from the server', () => {
    const state = confirmStart({ state: started(), tripId: 't1', remote: remote() });
    expect(state.active.t1).toMatchObject({
      shareUrl: 'https://api.example.com/api/safety/token',
      overdueAlertSent: false,
      startError: null,
    });
  });

  it('leaves a newer local check-in alone', () => {
    const state = started();
    expect(confirmStart({ state, tripId: 't1', remote: remote({ id: 'old' }) })).toBe(state);
  });
});

describe('reconcileRemote', () => {
  it('waits while this trip has writes queued', () => {
    const state = started();
    const result = reconcileRemote({ state, tripId: 't1', tripName: 'x', remote: null });
    expect(result).toEqual({ state, removed: null });
  });

  it('marks the overdue alert sent', () => {
    const state = confirmed(started());
    const result = reconcileRemote({
      state,
      tripId: 't1',
      tripName: 'Enchantments',
      remote: remote({ overdueAlertSentAt: '2026-09-14T04:00:00.000Z' }),
    });
    expect(result.state.active.t1?.overdueAlertSent).toBe(true);
  });

  it('picks up a check-in started on another device', () => {
    const result = reconcileRemote({
      state: EMPTY_SAFETY_STATE,
      tripId: 't1',
      tripName: 'Enchantments',
      remote: remote(),
    });
    expect(result.state.active.t1).toMatchObject({
      id: 'ci1',
      tripName: 'Enchantments',
      trackingEnabled: true,
      graceMinutes: 120,
      shareUrl: 'https://api.example.com/api/safety/token',
    });
  });

  it('drops a confirmed check-in that ended elsewhere', () => {
    const state = confirmed(started());
    const result = reconcileRemote({ state, tripId: 't1', tripName: 'x', remote: null });
    expect(result.state.active).toEqual({});
    expect(result.removed?.id).toBe('ci1');
  });

  it('ignores a stale read of a check-in just ended here', () => {
    const { state } = endCheckIn({
      state: confirmed(started()),
      tripId: 't1',
      outcome: 'safe',
      endedAt: now,
    });
    const result = reconcileRemote({ state, tripId: 't1', tripName: 'x', remote: remote() });
    expect(result).toEqual({ state, removed: null });
  });

  it('keeps an unconfirmed check-in when the server has none', () => {
    const state = { ...started(), queue: [] };
    const result = reconcileRemote({ state, tripId: 't1', tripName: 'x', remote: null });
    expect(result).toEqual({ state, removed: null });
  });
});

describe('dropRefused', () => {
  it('drops a refused start with everything queued behind it and shows why', () => {
    let state = started();
    state = recordCheckIn({ state, tripId: 't1', id: 'l1', fix });
    state = dropRefused({ state, errorMessage: 'Trip not found' });
    expect(state.queue).toEqual([]);
    expect(state.active.t1?.startError).toBe('Trip not found');
  });

  it('drops any other refused write on its own', () => {
    let state = confirmed(started());
    state = recordCheckIn({ state, tripId: 't1', id: 'l1', fix });
    state = extendCheckIn({ state, tripId: 't1', expectedReturnAt: now }).state;
    state = dropRefused({ state, errorMessage: 'bad' });
    expect(state.queue.map((op) => op.kind)).toEqual(['extend']);
  });

  it('does nothing with an empty queue', () => {
    expect(dropRefused({ state: EMPTY_SAFETY_STATE, errorMessage: 'x' })).toBe(EMPTY_SAFETY_STATE);
  });

  it('leaves a newer check-in alone when an old start is refused', () => {
    const replaced: SafetyState = { ...started(), active: started({ id: 'ci2' }).active };
    expect(dropRefused({ state: replaced, errorMessage: 'x' }).active.t1?.startError).toBe(
      undefined,
    );
  });
});

describe('queue helpers', () => {
  it.each([
    [undefined, true],
    [null, true],
    [401, true],
    [408, true],
    [429, true],
    [503, true],
    [400, false],
    [403, false],
    [404, false],
  ])('isRetryable(%s) is %s', (status, expected) => {
    expect(isRetryable(status)).toBe(expected);
  });

  it('counts writes waiting for this trip', () => {
    const state = recordCheckIn({ state: started(), tripId: 't1', id: 'l1', fix });
    expect(pendingCount({ state, tripId: 't1' })).toBe(2);
    expect(pendingCount({ state, tripId: 'other' })).toBe(0);
  });

  it('knows when any check-in is tracking', () => {
    expect(hasTrackingCheckIn(started())).toBe(false);
    expect(hasTrackingCheckIn(started({ tracking: true }))).toBe(true);
  });
});

describe('offline emergency contacts', () => {
  const stamp = '2026-12-03T10:00:00.000Z';
  const add = (id: string, name: string): PendingContactOperation => ({
    kind: 'addContact',
    checkInId: null,
    contactId: id,
    request: { id, name, email: `${id}@example.com`, phone: null, isDefault: false },
  });
  const update = (id: string, name: string): PendingContactOperation => ({
    kind: 'updateContact',
    checkInId: null,
    contactId: id,
    request: { name, email: `${id}@example.com`, phone: null, isDefault: false },
  });
  const asDefault = (op: PendingContactOperation): PendingContactOperation => {
    if (op.kind === 'addContact') return { ...op, request: { ...op.request, isDefault: true } };
    if (op.kind === 'updateContact') return { ...op, request: { ...op.request, isDefault: true } };
    return op;
  };
  const remove = (id: string): PendingContactOperation => ({
    kind: 'deleteContact',
    checkInId: null,
    contactId: id,
  });
  const write = (state: SafetyState, operation: PendingContactOperation) =>
    queueContactWrite({ state, operation, now: stamp });

  it('an added contact shows at once, queued and waiting', () => {
    const state = write(EMPTY_SAFETY_STATE, add('c2', 'Sam'));
    expect(state.contacts.map((c) => c.name)).toEqual(['Sam']);
    expect(state.contacts[0]?.createdAt).toBe(stamp);
    expect(state.queue).toEqual([add('c2', 'Sam')]);
    expect([...waitingContactIds(state.queue)]).toEqual(['c2']);
  });

  it('an edit applies locally and a new default clears the old one', () => {
    const base: SafetyState = { ...EMPTY_SAFETY_STATE, contacts: [mom] };
    const state = write(write(base, add('c2', 'Sam')), asDefault(update('c2', 'Sam R')));
    expect(state.contacts.map((c) => [c.name, c.isDefault])).toEqual([
      ['Mom', false],
      ['Sam R', true],
    ]);
    expect(state.queue.map((op) => op.kind)).toEqual(['addContact', 'updateContact']);
  });

  it('removing a contact the server never received forgets it and its writes', () => {
    const state = write(
      write(write(EMPTY_SAFETY_STATE, add('c2', 'Sam')), update('c2', 'Sammy')),
      remove('c2'),
    );
    expect(state.contacts).toEqual([]);
    expect(state.queue).toEqual([]);
  });

  it('removing a contact whose add was sent, even unanswered, queues the delete behind it', () => {
    const added = write(EMPTY_SAFETY_STATE, add('c2', 'Sam'));
    const sent = markContactAddAttempted({ state: added, contactId: 'c2' });
    const state = write(sent, remove('c2'));
    expect(state.contacts).toEqual([]);
    expect(state.queue.map((op) => op.kind)).toEqual(['addContact', 'deleteContact']);
    expect(waitingContactIds(state.queue).size).toBe(0);
  });

  it('marking an add as sent twice records it once', () => {
    const sent = markContactAddAttempted({ state: EMPTY_SAFETY_STATE, contactId: 'c2' });
    expect(markContactAddAttempted({ state: sent, contactId: 'c2' })).toBe(sent);
    expect(sent.attemptedContactAdds).toEqual(['c2']);
  });

  it('settling forgets attempts whose add has left the queue', () => {
    const state: SafetyState = {
      ...EMPTY_SAFETY_STATE,
      queue: [add('c3', 'Ana')],
      attemptedContactAdds: ['c2', 'c3'],
    };
    expect(settleContactAdds(state).attemptedContactAdds).toEqual(['c3']);
    const settled = settleContactAdds(state);
    expect(settleContactAdds(settled)).toBe(settled);
    expect(settleContactAdds(EMPTY_SAFETY_STATE)).toBe(EMPTY_SAFETY_STATE);
  });

  it('removing a contact the server has queues a delete', () => {
    const state = write({ ...EMPTY_SAFETY_STATE, contacts: [mom] }, remove('c1'));
    expect(state.contacts).toEqual([]);
    expect(state.queue).toEqual([remove('c1')]);
  });

  it('a trip started with a waiting contact is queued behind it', () => {
    const state = write(EMPTY_SAFETY_STATE, add('c2', 'Sam'));
    const sam = state.contacts[0];
    if (!sam) throw new Error('contact missing');
    const { state: next } = startCheckIn({
      state,
      id: 'ci9',
      tripId: 't1',
      tripName: 'Enchantments',
      contacts: [sam],
      expectedReturnAt: new Date('2026-12-04T02:00:00.000Z'),
      graceMinutes: 120,
      gear: [],
      trackingEnabled: false,
      now,
      timeZone: 'America/Los_Angeles',
    });
    expect(next.queue.map((op) => op.kind)).toEqual(['addContact', 'start']);
    expect(pendingCount({ state: next, tripId: 't1' })).toBe(1);
  });

  it('waiting writes stay on top of the server list', () => {
    const sam: EmergencyContact = { ...mom, id: 'c2', name: 'Sam', isDefault: false };
    const result = overlayContacts({
      contacts: [mom, sam],
      queue: [asDefault(add('c3', 'Ana')), update('c2', 'Sam R'), remove('c1'), ...started().queue],
      now: stamp,
    });
    expect(result.map((c) => [c.name, c.isDefault])).toEqual([
      ['Sam R', false],
      ['Ana', true],
    ]);
  });

  it('an edit to a contact that is gone changes nothing', () => {
    expect(
      applyContactOperation({ contacts: [mom], operation: update('zz', 'Ghost'), now: stamp }),
    ).toEqual([mom]);
  });

  it('a refused contact write is dropped so later writes can go', () => {
    const state = write(write(EMPTY_SAFETY_STATE, add('c2', 'Sam')), add('c3', 'Ana'));
    expect(dropRefused({ state, errorMessage: 'nope' }).queue).toEqual([add('c3', 'Ana')]);
  });

  it('a queued contact write does not hold back a check-in refresh', () => {
    const base = started();
    const confirmed = confirmStart({
      state: { ...base, queue: [] },
      tripId: 't1',
      remote: remote(),
    });
    const state = write(confirmed, add('c2', 'Sam'));
    const result = reconcileRemote({ state, tripId: 't1', tripName: 'Enchantments', remote: null });
    expect(result.removed?.id).toBe('ci1');
  });
});

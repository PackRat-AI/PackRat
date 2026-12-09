import { describe, expect, it } from 'vitest';
import {
  addedByLookup,
  avatarStack,
  firstNameOf,
  initialsFor,
  lastChangedByLabel,
  normalizeInviteEmail,
  sharedPacksTotal,
} from '../format';

describe('avatarStack', () => {
  it('shows everyone when they fit', () => {
    expect(avatarStack({ people: ['a', 'b', 'c'], max: 3 })).toEqual({
      visible: ['a', 'b', 'c'],
      overflow: 0,
    });
  });

  it('gives the last slot to the +N bubble when there are more', () => {
    expect(avatarStack({ people: ['a', 'b', 'c', 'd', 'e'], max: 4 })).toEqual({
      visible: ['a', 'b', 'c'],
      overflow: 2,
    });
  });

  it('collapses to a bare count with one slot', () => {
    expect(avatarStack({ people: ['a', 'b'], max: 1 })).toEqual({ visible: [], overflow: 2 });
  });

  it('counts people beyond the list from the total', () => {
    expect(avatarStack({ people: ['a', 'b'], max: 4, total: 6 })).toEqual({
      visible: ['a', 'b'],
      overflow: 4,
    });
    expect(avatarStack({ people: ['a', 'b'], max: 4, total: 3 })).toEqual({
      visible: ['a', 'b'],
      overflow: 0,
    });
  });

  it('treats a negative max as zero', () => {
    expect(avatarStack({ people: [], max: -2 })).toEqual({ visible: [], overflow: 0 });
    expect(avatarStack({ people: ['a'], max: -2 })).toEqual({ visible: [], overflow: 1 });
  });
});

describe('initialsFor', () => {
  it('takes the first and last initials', () => {
    expect(initialsFor('sam de la cruz')).toBe('SC');
  });

  it('takes one initial for a single name', () => {
    expect(initialsFor('  priya ')).toBe('P');
  });

  it('falls back to a question mark for a blank name', () => {
    expect(initialsFor('   ')).toBe('?');
  });
});

describe('firstNameOf', () => {
  it('keeps the first word', () => {
    expect(firstNameOf(' Sam Lee ')).toBe('Sam');
  });

  it('returns the input when it is blank', () => {
    expect(firstNameOf('')).toBe('');
  });
});

describe('lastChangedByLabel', () => {
  it('says nothing when nobody has changed the pack', () => {
    expect(lastChangedByLabel({ lastChangedBy: null, myUserId: 'u1' })).toEqual({ kind: 'none' });
  });

  it('says you for your own change', () => {
    expect(
      lastChangedByLabel({ lastChangedBy: { userId: 'u1', name: 'Me Myself' }, myUserId: 'u1' }),
    ).toEqual({ kind: 'you' });
  });

  it('names someone else by first name', () => {
    expect(
      lastChangedByLabel({ lastChangedBy: { userId: 'u2', name: 'Sam Lee' }, myUserId: null }),
    ).toEqual({ kind: 'person', name: 'Sam' });
  });
});

describe('normalizeInviteEmail', () => {
  it('trims and lowercases a valid address', () => {
    expect(normalizeInviteEmail('  Sam@Example.COM ')).toBe('sam@example.com');
  });

  it.each(['', 'sam', 'sam@', 'sam@example', 'sam @example.com'])('rejects %j', (input) => {
    expect(normalizeInviteEmail(input)).toBeNull();
  });

  it('rejects an address longer than the API accepts', () => {
    expect(normalizeInviteEmail(`${'a'.repeat(320)}@example.com`)).toBeNull();
  });
});

describe('addedByLookup', () => {
  const lookup = addedByLookup({
    people: [
      { userId: 'u1', name: 'Me Myself' },
      { userId: 'u2', name: 'Sam Lee' },
    ],
    myUserId: 'u1',
  });

  it('names the viewer as you', () => {
    expect(lookup('u1')).toEqual({ kind: 'you' });
  });

  it('names a member by first name, matching numeric ids as strings', () => {
    expect(lookup('u2')).toEqual({ kind: 'person', name: 'Sam' });
    const numeric = addedByLookup({ people: [{ userId: '7', name: 'Ana' }], myUserId: null });
    expect(numeric(7)).toEqual({ kind: 'person', name: 'Ana' });
  });

  it('returns null for someone no longer in the pack or no adder', () => {
    expect(lookup('gone')).toBeNull();
    expect(lookup(null)).toBeNull();
    expect(lookup(undefined)).toBeNull();
  });
});

describe('sharedPacksTotal', () => {
  it('adds both lists', () => {
    expect(sharedPacksTotal({ withMe: [1, 2], byMe: [3] })).toBe(3);
  });

  it('is null until both lists are known', () => {
    expect(sharedPacksTotal({ withMe: [1], byMe: undefined })).toBeNull();
    expect(sharedPacksTotal({ withMe: undefined, byMe: [] })).toBeNull();
  });
});

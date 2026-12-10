import { atom } from 'jotai';

/**
 * A one-off confirmation the profile shows when it next comes into view, set by a screen pushed on
 * top of it (the name editor) just before it closes. The profile clears it once shown.
 */
export type ProfileNotice = 'nameSaved';

export const profileNoticeAtom = atom<ProfileNotice | null>(null);

/**
 * Shared-pack invite links (`packratai.com/packs/join/{token}`). The apps join the pack from the
 * link; a browser gets a page that sends the visitor to the app. Kept free of React and Next
 * imports so the Worker can bundle it.
 */

/** Path prefix the invite page owns. Checked before `/packs/` so it never reads as a pack id. */
export const PACK_INVITE_PREFIX = '/packs/join/';

/** Exported page that renders every invite link. */
export const PACK_INVITE_SHELL_PATH = '/packs/join';

export const PACK_INVITE_TITLE = 'Pack invite | PackRat';

const INVITE_PATH_PATTERN = /^\/packs\/join\/([A-Za-z0-9_-]{1,128})\/?$/;

/** The token in a `/packs/join/{token}` path, or `null` when the path is not a well-formed invite. */
export function parseInviteToken(pathname: string): string | null {
  return INVITE_PATH_PATTERN.exec(pathname)?.[1] ?? null;
}

/** Custom-scheme link that opens the invite in the app, which joins the pack. */
export function packInviteAppUrl(token: string): string {
  return `packrat://packs/join/${token}`;
}

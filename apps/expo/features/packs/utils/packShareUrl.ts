import { SHARE_BASE_URL } from 'expo-app/features/feed/utils/share';
import type { Pack } from '../types';

/**
 * The link that opens a pack in PackRat, or its web page for anyone without the
 * app. Only public packs have one; a private pack has no link.
 */
export function packShareUrl(pack: Pick<Pack, 'id' | 'isPublic'>): string | null {
  return pack.isPublic ? `${SHARE_BASE_URL}/packs/${pack.id}` : null;
}

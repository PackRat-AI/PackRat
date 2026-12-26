import { SHARE_BASE_URL } from 'expo-app/features/feed/utils/share';

/**
 * The link that opens a pack in PackRat, or its web page for anyone without the
 * app. It only opens for others while the pack is shared with anyone with the link.
 */
export function packLinkUrl(id: string): string {
  return `${SHARE_BASE_URL}/packs/${id}`;
}

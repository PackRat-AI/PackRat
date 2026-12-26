/**
 * Photos on items in a pack shared with me. Image keys are normally stored bare and resolved
 * against the adder's user id, which breaks when someone else replaces the photo, so photos added
 * this way are stored as their full public URL, as gear photos added to packs already are.
 */

const TRAILING_SLASHES = /\/+$/;

/** The public URL of an uploaded object. */
export function publicObjectUrl({ baseUrl, key }: { baseUrl: string; key: string }): string {
  return `${baseUrl.replace(TRAILING_SLASHES, '')}/${key}`;
}

/**
 * What to send as the item's `image`: the new upload, null when the photo was removed, or
 * undefined to leave it as it is.
 */
export function sharedItemImageChange({
  uploadedUrl,
  fieldValue,
  initialValue,
}: {
  uploadedUrl: string | null;
  fieldValue: string | null;
  initialValue: string | null;
}): string | null | undefined {
  if (uploadedUrl) return uploadedUrl;
  if (fieldValue === null && initialValue !== null) return null;
  return undefined;
}

/**
 * The month and year an account was made, e.g. "March 2024", or `null` when the date is missing or
 * unreadable so the profile can leave the row out.
 */
export function formatMemberSince({
  createdAt,
  locale,
}: {
  createdAt: string | Date | null | undefined;
  locale?: string;
}): string | null {
  if (!createdAt) return null;
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
}

import type { PackMemberRole } from '@packrat/db/schema';

/** Host the apps and the landing site share for pack links. */
export const SHARE_BASE_URL = 'https://packratai.com';

/** Join link for an invite token or a pack's invite-link token. Covered by the `/packs/*` app link. */
export function joinUrlFor(token: string): string {
  return `${SHARE_BASE_URL}/packs/join/${encodeURIComponent(token)}`;
}

export function invitedPush({ inviterName, packName }: { inviterName: string; packName: string }) {
  return {
    title: `${inviterName} invited you to ${packName}`,
    body: 'Open Shared Packs to accept or decline.',
  };
}

export function acceptedPush({
  memberName,
  packName,
  role,
}: {
  memberName: string;
  packName: string;
  role: PackMemberRole;
}) {
  return {
    title: `${memberName} joined ${packName}`,
    body:
      role === 'editor' ? 'They can now add and change gear.' : 'They can now see the gear list.',
  };
}

export function removedPush({ ownerName, packName }: { ownerName: string; packName: string }) {
  return {
    title: `You're no longer in ${packName}`,
    body: `${ownerName} removed you from this shared pack.`,
  };
}

const HTML_ESCAPES: Readonly<Record<string, string>> = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});
const HTML_SPECIAL = /[&<>"']/g;

function escapeHtml(value: string): string {
  return value.replace(HTML_SPECIAL, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/** Invite email for an address with no PackRat account. */
export function inviteEmail({
  inviterName,
  packName,
  role,
  url,
}: {
  inviterName: string;
  packName: string;
  role: PackMemberRole;
  url: string;
}): { subject: string; html: string; text: string } {
  const roleLine =
    role === 'editor'
      ? 'As an editor, you can add and change gear.'
      : 'As a viewer, you can see the full gear list.';
  const intro = `${inviterName} wants to plan ${packName} with you. ${roleLine}`;
  const footer = 'Not expecting this? You can ignore this email.';
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>Join ${escapeHtml(packName)}</h2>
      <p>${escapeHtml(intro)}</p>
      <div style="text-align: center; margin: 30px 0;">
        <a href="${escapeHtml(url)}" style="background-color: #2f6f4f; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold;">Join the pack</a>
      </div>
      <p style="color: #666666;">${escapeHtml(footer)}</p>
    </div>
  `;
  return {
    subject: `${inviterName} invited you to ${packName} on PackRat`,
    html,
    text: `${intro}\n\nJoin the pack: ${url}\n\n${footer}`,
  };
}

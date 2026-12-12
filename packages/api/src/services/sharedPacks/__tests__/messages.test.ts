import { describe, expect, it } from 'vitest';
import { acceptedPush, invitedPush, inviteEmail, joinUrlFor, removedPush } from '../messages';

describe('joinUrlFor', () => {
  it('builds a /packs/join link on the share host', () => {
    expect(joinUrlFor('abc_-1')).toBe('https://packratai.com/packs/join/abc_-1');
  });
});

describe('push copy', () => {
  it('names the inviter and the pack', () => {
    expect(invitedPush({ inviterName: 'Olive', packName: 'JMT' })).toEqual({
      title: 'Olive invited you to JMT',
      body: 'Open Shared Packs to accept or decline.',
    });
  });

  it('says what a new viewer can do', () => {
    expect(acceptedPush({ memberName: 'Ana', packName: 'JMT', role: 'viewer' })).toEqual({
      title: 'Ana joined JMT',
      body: 'They can now see the gear list.',
    });
  });

  it('tells a removed member who removed them', () => {
    expect(removedPush({ ownerName: 'Olive', packName: 'JMT' }).body).toBe(
      'Olive removed you from this shared pack.',
    );
  });
});

describe('inviteEmail', () => {
  it('escapes names in the HTML and keeps the link in the text part', () => {
    const email = inviteEmail({
      inviterName: 'Olive <script>',
      packName: 'R&R',
      role: 'editor',
      url: 'https://packratai.com/packs/join/tok',
    });
    expect(email.subject).toBe('Olive <script> invited you to R&R on PackRat');
    expect(email.html).toContain('Join R&amp;R');
    expect(email.html).toContain('Olive &lt;script&gt;');
    expect(email.html).not.toContain('<script>');
    expect(email.text).toBe(
      'Olive <script> wants to plan R&R with you. As an editor, you can add and change gear.\n\n' +
        'Join the pack: https://packratai.com/packs/join/tok\n\n' +
        'Not expecting this? You can ignore this email.',
    );
  });
});

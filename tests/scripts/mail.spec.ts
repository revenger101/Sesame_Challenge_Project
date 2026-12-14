import { existsSync } from 'node:fs';

import { mailsReminder, pageUrl, parseList, renderMail } from '../../scripts/lib/mail';

const APP = 'https://challenge.example';

describe('pageUrl', () => {
  it('opens pages of the app only', () => {
    expect(pageUrl(APP, '/app/team')).toBe(`${APP}/app/team`);
    expect(pageUrl(APP, '/app')).toBe(`${APP}/app`);
    expect(pageUrl(APP, '/auth/register')).toBe(`${APP}/auth/register`);
    expect(pageUrl(APP, null)).toBe(`${APP}/app/inbox`);
    // Glued to our address, these would lead to another site.
    for (const link of ['@evil.example', '.evil.example', 'https://evil.example', '/application', ':80@evil.example'])
      expect(pageUrl(APP, link)).toBe(`${APP}/app/inbox`);
    expect(pageUrl('', '/app/team')).toBe('');
  });
});

describe('renderMail', () => {
  it('escapes what people typed', () => {
    const mail = renderMail({
      title: 'Équipe <script>alert(1)</script>\r\nBcc: x@y.z',
      body: 'Ligne 1 & "2"\n<img src=x>',
      kind: 'team',
      link: '/app/team',
      appUrl: APP,
    });
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<img src=x');
    expect(mail.html).toContain('Ligne 1 &amp; &quot;2&quot;<br>');
    expect(mail.html).toContain(`href="${APP}/app/team"`);
    expect(mail.text).toContain('Ligne 1 & "2"');
    expect(mail.text).toContain(`${APP}/app/team`);
  });

  it('has no button nor logo without an address', () => {
    const { html } = renderMail({ title: 'T', body: 'B', kind: 'broadcast', link: null, appUrl: '' });
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('<img');
  });

  it('names the kind of message and what the button opens', () => {
    const mail = (kind: 'broadcast' | 'reminder' | 'evaluation', link: string | null) =>
      renderMail({ title: 'T', body: 'B', kind, link, appUrl: APP }).html;
    expect(mail('broadcast', '/auth/register')).toContain('>Activer mon compte</a>');
    expect(mail('broadcast', '/auth/register')).toContain('>Invitation</span>');
    expect(mail('evaluation', '/app/evaluations/x1')).toContain('>Ouvrir l’évaluation</a>');
    expect(mail('reminder', null)).toContain('>Rappel</span>');
    expect(mail('reminder', null)).toContain('>Ouvrir l’application</a>');
  });

  it('shows the logo that the app publishes', () => {
    expect(existsSync('src/assets/brand/sesame-email.png')).toBe(true);
    expect(renderMail({ title: 'T', body: 'B', kind: 'team', link: null, appUrl: APP }).html).toContain(
      `src="${APP}/assets/brand/sesame-email.png"`,
    );
  });
});

describe('settings of the job', () => {
  it('reads lists', () => {
    expect([...parseList('', 'a,b')]).toEqual(['a', 'b']);
    expect([...parseList(' workshop , ', 'a')]).toEqual(['workshop']);
  });

  it('e-mails the earliest reminder unless told otherwise', () => {
    const offsets = [1440, 60];
    expect(offsets.map((o) => mailsReminder('first', o, offsets))).toEqual([true, false]);
    expect(offsets.map((o) => mailsReminder('all', o, offsets))).toEqual([true, true]);
    expect(offsets.map((o) => mailsReminder('none', o, offsets))).toEqual([false, false]);
  });
});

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
      url: `${APP}/app/team`,
    });
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toContain('Ligne 1 &amp; &quot;2&quot;<br>');
    expect(mail.html).toContain(`href="${APP}/app/team"`);
    expect(mail.text).toContain('Ligne 1 & "2"');
    expect(mail.text).toContain(`${APP}/app/team`);
  });

  it('has no button without an address', () => {
    expect(renderMail({ title: 'T', body: 'B', url: '' }).html).not.toContain('<a ');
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

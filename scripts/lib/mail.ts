/** E-mails of the notification job: which ones are sent, and what they look like. */

export interface MailContent {
  title: string;
  body: string;
  /** Absolute address opened by the button; '' = no button. */
  url: string;
}

const SIGNATURE = 'Challenge d’Entreprendre, Université SESAME';
const WHY = 'Vous recevez ce message parce que vous êtes inscrit au Challenge. Merci de ne pas y répondre.';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Absolute address of a page of the app. Anything that is not such a page falls
 * back to the inbox: titles and links are written by people, and an address like
 * "@elsewhere" glued to ours would lead to another site.
 */
export function pageUrl(appUrl: string, link: string | null | undefined): string {
  if (!appUrl) return '';
  return `${appUrl}${link && /^\/(app|auth)(\/|$)/.test(link) ? link : '/app/inbox'}`;
}

/** Subject, plain text and HTML. Tables and inline styles: mail programs ignore the rest. */
export function renderMail(m: MailContent): { subject: string; text: string; html: string } {
  const subject = m.title.replace(/\s+/g, ' ').trim();
  const text = [m.body, ...(m.url ? ['', `Ouvrir dans l’application : ${m.url}`] : []), '', `— ${SIGNATURE}`, WHY].join(
    '\n',
  );

  const button = m.url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 0"><tr><td style="border-radius:8px;background:#003c9a"><a href="${escapeHtml(m.url)}" style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:bold;text-decoration:none">Ouvrir dans l’application</a></td></tr></table>`
    : '';
  const html = `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f5f7fb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f7fb;font-family:Arial,Helvetica,sans-serif"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dfe5f0;border-radius:12px">
<tr><td style="padding:16px 24px;background:#002766;border-radius:12px 12px 0 0;color:#ffffff;font-size:15px;font-weight:bold">SESAME <span style="color:#39c1bb">·</span> Challenge d’Entreprendre</td></tr>
<tr><td style="padding:28px 24px;color:#1b2540;font-size:16px;line-height:1.55">
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#002766">${escapeHtml(subject)}</h1>
<div>${escapeHtml(m.body).replace(/\r?\n/g, '<br>')}</div>
${button}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #dfe5f0;color:#5a6785;font-size:13px;line-height:1.5">${SIGNATURE}<br>${WHY}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
  return { subject, text, html };
}

/** "workshop, booking" → set; empty = the given default. */
export function parseList(value: string, fallback: string): Set<string> {
  return new Set(
    (value || fallback)
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  );
}

export type ReminderMails = 'first' | 'all' | 'none';

/**
 * Which reminders are also e-mailed. By default the earliest one only (24 h
 * before): an e-mail one hour before is rarely read in time, and free mail
 * accounts limit the messages per day.
 */
export function mailsReminder(mode: ReminderMails, offset: number, offsets: readonly number[]): boolean {
  if (mode === 'all') return true;
  return mode === 'first' && offset === Math.max(...offsets);
}

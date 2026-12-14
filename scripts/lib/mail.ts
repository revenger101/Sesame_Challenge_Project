/** E-mails of the notification job: which ones are sent, and what they look like. */
import type { NotificationKind } from '../../src/app/domain/models';

export type MailKind = NotificationKind | 'reminder';

export interface MailContent {
  title: string;
  body: string;
  kind: MailKind;
  /** Page of the app opened by the button; none = the inbox. */
  link: string | null;
  /** Public address of the app; '' = neither button nor logo. */
  appUrl: string;
}

const SIGNATURE = 'Challenge d’Entreprendre, Université SESAME';
const WHY = 'Vous recevez ce message parce que vous êtes inscrit au Challenge. Merci de ne pas y répondre.';

/** Colours of the SESAME charter, as in src/theme/variables.scss (mail programs know no variables). */
const COLOR = {
  header: '#00276a',
  navy: '#003c9a',
  teal: '#39c1bb',
  tealText: '#0f7a75',
  tealTint: '#e8f8f7',
  text: '#1b2540',
  muted: '#5a6785',
  border: '#dfe5f0',
  page: '#f5f7fb',
};

/** Small label above the title. */
const KIND_LABELS: Record<MailKind, string> = {
  workshop: 'Atelier',
  booking: 'Rendez-vous expert',
  evaluation: 'Évaluation',
  team: 'Équipe',
  broadcast: 'Information',
  reminder: 'Rappel',
};

/** Text of the button, from the page it opens (first match). */
const BUTTONS: readonly (readonly [prefix: string, text: string])[] = [
  ['/auth/register', 'Activer mon compte'],
  ['/app/calendar', 'Voir mon agenda'],
  ['/app/slots', 'Voir les rendez-vous'],
  ['/app/team', 'Voir mon équipe'],
  ['/app/evaluations/', 'Ouvrir l’évaluation'],
  ['/app/evaluations', 'Voir mes évaluations'],
];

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
  const url = pageUrl(m.appUrl, m.link);
  const action = BUTTONS.find(([prefix]) => url.startsWith(m.appUrl + prefix))?.[1] ?? 'Ouvrir l’application';
  const label = url.endsWith('/auth/register') ? 'Invitation' : KIND_LABELS[m.kind];

  const text = [m.body, ...(url ? ['', `${action} : ${url}`] : []), '', `— ${SIGNATURE}`, WHY].join('\n');

  const href = escapeHtml(url);
  // The size is repeated in the attributes for Outlook. Pictures are often blocked: the text then looks like the logo.
  const logo = m.appUrl
    ? `<img src="${escapeHtml(m.appUrl)}/assets/brand/sesame-email.png" width="96" height="40" alt="SESAME" style="display:block;border:0;width:96px;height:40px;color:#ffffff;font-size:20px;font-weight:bold;letter-spacing:1px">`
    : '<span style="color:#ffffff;font-size:20px;font-weight:bold;letter-spacing:1px">SESAME</span>';
  const button = url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 0"><tr><td bgcolor="${COLOR.navy}" style="border-radius:10px;background:${COLOR.navy}"><a href="${href}" style="display:inline-block;padding:14px 26px;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none">${action}</a></td></tr></table>
<p style="margin:24px 0 0;color:${COLOR.muted};font-size:13px;line-height:1.5">Le bouton ne marche pas ? Copiez cette adresse dans votre navigateur :<br><a href="${href}" style="color:${COLOR.navy};word-break:break-all">${href}</a></p>`
    : '';
  const html = `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${COLOR.page}">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(m.body.replace(/\s+/g, ' ').slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${COLOR.page}" style="background:${COLOR.page};font-family:'Segoe UI',Arial,Helvetica,sans-serif"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border:1px solid ${COLOR.border};border-radius:14px;border-collapse:separate;overflow:hidden;text-align:left">
<tr><td bgcolor="${COLOR.header}" style="padding:22px 28px;background:${COLOR.header};border-bottom:4px solid ${COLOR.teal};border-radius:13px 13px 0 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="96">${logo}</td><td align="right" style="padding-left:16px;color:#ffffff;font-size:15px;line-height:1.35">Challenge<br><span style="color:${COLOR.teal};font-weight:bold">d’Entreprendre</span></td></tr></table>
</td></tr>
<tr><td style="padding:32px 28px;color:${COLOR.text};font-size:16px;line-height:1.6">
<span style="display:inline-block;padding:4px 12px;border-radius:99px;background:${COLOR.tealTint};color:${COLOR.tealText};font-size:13px;font-weight:bold;line-height:1.5">${label}</span>
<h1 style="margin:14px 0 12px;font-size:23px;line-height:1.3;color:${COLOR.header}">${escapeHtml(subject)}</h1>
<div>${escapeHtml(m.body).replace(/\r?\n/g, '<br>')}</div>
${button}
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid ${COLOR.border};color:${COLOR.muted};font-size:13px;line-height:1.5"><strong style="color:${COLOR.header}">${SIGNATURE}</strong><br>${WHY}</td></tr>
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

/**
 * Notification job, run by GitHub Actions on a schedule (.github/workflows/notify.yml).
 * The app writes notifications to `notificationQueue`; this job, which holds the
 * only credentials allowed to send, delivers them. Nothing here runs on Firebase:
 * the project stays on the free Spark plan (no Cloud Functions).
 *
 *  1. Queue: every notification with `sentAt == null` is pushed (FCM) to the
 *     recipients' devices, e-mailed (SMTP), then stamped `sentAt`. Tokens that
 *     FCM reports as dead are deleted. Notifications older than a day are only
 *     stamped: nobody wants last month's news when the job is switched on.
 *  2. Reminders of activities and deadlines (24 h / 1 h before by default, per
 *     edition settings), by push and e-mail. The Android app schedules its own
 *     for the activities, so those are pushed to web devices only.
 *     `reminderLog` guarantees each reminder is sent once.
 *
 * E-mails only go to people of the edition: the queue is written by the app, and
 * this account must never be usable to write to anybody else.
 *
 * Environment:
 *   GOOGLE_APPLICATION_CREDENTIALS  path to a service account key or to the keyless sign-in of GitHub
 *                                   (or FIREBASE_SERVICE_ACCOUNT = a key's JSON), see lib/credentials.ts
 *   APP_URL                         public URL of the PWA, e.g. https://sesame-challenge-prod.web.app
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM   optional e-mail channel
 *   EMAIL_KINDS                     notification kinds also sent by e-mail (default: all of them)
 *   EMAIL_REMINDERS                 reminders also sent by e-mail: first (default: the earliest one), all, none
 *   REMINDER_WINDOW_MINUTES         how late a reminder may still go out (default 40, > schedule interval)
 *   DRY_RUN=1                       log what would be sent, write nothing
 *   TZ=Africa/Tunis                 dates in messages are formatted in this time zone
 *
 * Run locally: npm run notify (with the variables above).
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';

import { workshopRecipients } from '../src/app/domain/audience';
import { deadlineNotices } from '../src/app/domain/deadlines';
import type {
  Booking,
  Edition,
  Evaluation,
  NotificationKind,
  QueuedNotification,
  RosterEntry,
  Team,
  Workshop,
} from '../src/app/domain/models';
import { formatDate } from '../src/app/shared/format';

import { googleCredential } from './lib/credentials';
import { mailsReminder, pageUrl, parseList, renderMail, type ReminderMails } from './lib/mail';

const env = (name: string): string => process.env[name]?.trim() ?? '';
const DRY_RUN = env('DRY_RUN') === '1';
const APP_URL = env('APP_URL').replace(/\/$/, '');
const EMAIL_KINDS = parseList(env('EMAIL_KINDS'), 'workshop,booking,evaluation,team,broadcast');
const EMAIL_REMINDERS = (env('EMAIL_REMINDERS') || 'first') as ReminderMails;
const WINDOW_MIN = Number(env('REMINDER_WINDOW_MINUTES') || 40);
const MAX_QUEUE = 200;
const MIN = 60_000;
/** Older notifications stay in the inbox but are no longer announced. */
const MAX_AGE = 24 * 60 * MIN;

initializeApp({ credential: googleCredential() });
const db = getFirestore();
const messaging = getMessaging();

const stats = {
  queued: 0,
  expired: 0,
  pushed: 0,
  pushFailed: 0,
  devicesRemoved: 0,
  emailed: 0,
  emailFailed: 0,
  reminders: 0,
};

// ── Helpers ────────────────────────────────────────────────────────────────

/** Firestore Timestamps → Dates, recursively. */
function plain<T>(value: unknown): T {
  if (value && typeof value === 'object') {
    if (typeof (value as { toDate?: unknown }).toDate === 'function')
      return (value as { toDate(): Date }).toDate() as T;
    if (Array.isArray(value)) return value.map((v) => plain(v)) as T;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)])) as T;
  }
  return value as T;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const absolute = (link: string | null | undefined) => pageUrl(APP_URL, link);

interface Device {
  token: string;
  platform: string;
  ref: DocumentReference;
}

/** Registered devices of these people (users/{uid}/devices/{token}). */
async function devicesOf(emails: readonly string[], platform?: 'web'): Promise<Device[]> {
  const out = new Map<string, Device>();
  for (const group of chunk([...new Set(emails)], 30)) {
    const snap = await db.collectionGroup('devices').where('email', 'in', group).get();
    for (const d of snap.docs) {
      const device = {
        token: (d.get('token') as string) || d.id,
        platform: (d.get('platform') as string) || 'web',
        ref: d.ref,
      };
      if (!platform || device.platform === platform) out.set(device.token, device);
    }
  }
  return [...out.values()];
}

// Not "invalid-argument": a message that FCM finds malformed would remove every device.
const DEAD_TOKEN = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

async function push(
  devices: readonly Device[],
  title: string,
  body: string,
  link: string | null,
  kind: NotificationKind | 'reminder',
): Promise<void> {
  for (const group of chunk(devices, 500)) {
    const message: MulticastMessage = {
      tokens: group.map((d) => d.token),
      notification: { title, body },
      data: { link: link || '/app/inbox', kind },
      android: { priority: 'high', notification: { channelId: 'challenge', color: '#003c9a' } },
      webpush: {
        notification: { icon: '/assets/icon/icon-192.png', badge: '/assets/icon/badge-96.png' },
        ...(APP_URL ? { fcmOptions: { link: absolute(link) } } : {}),
      },
    };
    if (DRY_RUN) {
      console.log(`[dry-run] push « ${title} » → ${group.length} appareil(s)`);
      continue;
    }
    const res = await messaging.sendEachForMulticast(message);
    stats.pushed += res.successCount;
    stats.pushFailed += res.failureCount;
    await Promise.all(
      res.responses.map(async (r, i) => {
        if (r.success || !r.error || !DEAD_TOKEN.has(r.error.code)) return;
        await group[i].ref.delete();
        stats.devicesRemoved += 1;
      }),
    );
  }
}

type Mailer = { sendMail(options: Record<string, unknown>): Promise<unknown> };
let mailer: Mailer | null | undefined;

async function getMailer(): Promise<Mailer | null> {
  if (mailer !== undefined) return mailer;
  if (!env('SMTP_HOST') || !env('SMTP_FROM')) return (mailer = null);
  const { default: nodemailer } = await import('nodemailer');
  const port = Number(env('SMTP_PORT') || 587);
  mailer = nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port,
    secure: port === 465,
    auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: env('SMTP_PASS') } : undefined,
  });
  return mailer;
}

const known = new Map<string, boolean>();

/** Keeps the active people of the edition, and the admins. Looked up once per run. */
async function knownPeople(eid: string, emails: readonly string[]): Promise<string[]> {
  const unique = [...new Set(emails.map((e) => e.toLowerCase()))].filter((e) => e && !e.includes('/'));
  const key = (e: string) => `${eid}/${e}`;
  const lookUp = unique.filter((e) => !known.has(key(e)));
  if (lookUp.length > 0) {
    const people = await db.getAll(...lookUp.map((e) => db.doc(`editions/${eid}/roster/${e}`)));
    for (const [i, snap] of people.entries()) {
      const ok = snap.exists ? snap.get('active') === true : (await db.doc(`admins/${lookUp[i]}`).get()).exists;
      known.set(key(lookUp[i]), ok);
    }
  }
  return unique.filter((e) => known.get(key(e)));
}

/** E-mails in blind copy, by 50 (SMTP providers limit recipients per message). Never throws. */
async function email(
  eid: string,
  everyone: readonly string[],
  title: string,
  body: string,
  link: string | null,
  kind: NotificationKind | 'reminder',
): Promise<void> {
  try {
    const transport = await getMailer();
    if (!transport && !DRY_RUN) return;
    // Demo accounts (seed-beta.ts) use the reserved .test domain: sending there would only bounce.
    const recipients = (await knownPeople(eid, everyone)).filter((e) => !e.endsWith('.test'));
    const { subject, text, html } = renderMail({ title, body, kind, link, appUrl: APP_URL });
    for (const group of chunk(recipients, 50)) {
      if (DRY_RUN) {
        console.log(`[dry-run] e-mail « ${subject} » → ${group.length} destinataire(s)`);
        continue;
      }
      try {
        await transport!.sendMail({ from: env('SMTP_FROM'), to: env('SMTP_FROM'), bcc: group, subject, text, html });
        stats.emailed += group.length;
      } catch (err) {
        stats.emailFailed += group.length;
        // The code only: SMTP errors quote the addresses, and the logs of this repository are public.
        console.error(`Échec d’un envoi d’e-mail (${(err as { code?: string }).code ?? 'inconnu'})`);
      }
    }
  } catch (err) {
    stats.emailFailed += everyone.length;
    console.error(`Échec d’un envoi d’e-mail (${(err as { code?: string }).code ?? 'inconnu'})`);
  }
}

// ── 1. Queue ───────────────────────────────────────────────────────────────

async function processQueue(): Promise<void> {
  const snap = await db
    .collection('notificationQueue')
    .where('sentAt', '==', null)
    .orderBy('createdAt')
    .limit(MAX_QUEUE)
    .get();
  for (const doc of snap.docs) {
    const n = plain<QueuedNotification>(doc.data());
    const recipients = n.toEmails ?? [];
    const channels = n.channels ?? ['push'];
    if (n.createdAt && Date.now() - n.createdAt.getTime() > MAX_AGE) {
      stats.expired += 1;
      if (!DRY_RUN) await doc.ref.update({ sentAt: FieldValue.serverTimestamp(), expired: true });
      continue;
    }
    let failed = false;
    try {
      if (channels.includes('push')) await push(await devicesOf(recipients), n.title, n.body, n.link, n.kind);
    } catch (err) {
      failed = true;
      console.error(`Échec de l’envoi ${doc.id}`, err);
    }
    if (channels.includes('email') && EMAIL_KINDS.has(n.kind))
      await email(n.editionId, recipients, n.title, n.body, n.link, n.kind);
    stats.queued += 1;
    // A failed send is not retried forever: it is stamped with its error (visible in the console).
    if (!DRY_RUN) await doc.ref.update({ sentAt: FieldValue.serverTimestamp(), ...(failed ? { error: true } : {}) });
  }
}

// ── 2. Reminders ───────────────────────────────────────────────────────

interface Activity {
  key: string;
  title: string;
  start: Date;
  body: string;
  link: string;
  /** Android devices remind their owner of activities by themselves, but not of deadlines. */
  everyDevice?: boolean;
  recipients: () => Promise<string[]> | string[];
}

function offsetText(minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? 'demain' : `dans ${minutes / 1440} jours`;
  if (minutes % 60 === 0) return `dans ${minutes / 60} h`;
  return `dans ${minutes} min`;
}

const when = (start: Date, end: Date, place: string) =>
  `${formatDate(start, 'range', end)}${place ? ' · ' + place : ''}`;

async function processReminders(): Promise<void> {
  const eid = (await db.doc('config/app').get()).get('activeEditionId') as string | undefined;
  if (!eid) return;
  const editionSnap = await db.doc(`editions/${eid}`).get();
  if (!editionSnap.exists) return;
  const edition = plain<Edition>(editionSnap.data());
  const offsets = (edition.reminderOffsetsMinutes ?? []).filter((m) => m > 0);
  if (edition.archived || offsets.length === 0) return;

  const now = new Date();
  const until = new Date(now.getTime() + (Math.max(...offsets) + 5) * MIN);
  const isDue = (start: Date, offset: number) => {
    const due = start.getTime() - offset * MIN;
    return due <= now.getTime() + 2 * MIN && due > now.getTime() - WINDOW_MIN * MIN;
  };
  const between = async <T>(path: string, field: string): Promise<T[]> =>
    (await db.collection(path).where(field, '>=', now).where(field, '<=', until).get()).docs.map((d) => ({
      ...plain<T>(d.data()),
      id: d.id,
    }));

  const [workshops, bookings, evaluations] = await Promise.all([
    between<Workshop>(`editions/${eid}/workshops`, 'start'),
    between<Booking>(`editions/${eid}/bookings`, 'start'),
    between<Evaluation>(`editions/${eid}/evaluations`, 'scheduledAt'),
  ]);

  let people: { roster: RosterEntry[]; teams: Team[] } | null = null;
  const loadPeople = async () =>
    (people ??= {
      roster: (await db.collection(`editions/${eid}/roster`).get()).docs.map((d) => plain<RosterEntry>(d.data())),
      teams: (await db.collection(`editions/${eid}/teams`).get()).docs.map((d) => ({
        ...plain<Team>(d.data()),
        id: d.id,
      })),
    });

  const activities: Activity[] = [
    ...workshops.map((w) => ({
      key: `workshop_${w.id}`,
      title: w.title,
      start: w.start,
      body: when(w.start, w.end, w.room),
      link: '/app/calendar',
      recipients: async () => {
        const p = await loadPeople();
        return workshopRecipients(w.audience, p.roster, p.teams);
      },
    })),
    ...bookings.map((b) => ({
      key: `booking_${b.id}`,
      title: `Rendez-vous expert — ${b.teamName}`,
      start: b.start,
      body: when(b.start, b.end, b.location),
      link: '/app/slots',
      recipients: () => [...(b.teamEmails ?? [b.bookedByEmail]), b.expertEmail],
    })),
    ...evaluations
      .filter((e) => !e.locked && e.status !== 'evaluator_absent' && e.scheduledAt)
      .map((e) => ({
        key: `evaluation_${e.id}`,
        title: `Évaluation — ${e.teamName}`,
        start: e.scheduledAt as Date,
        body: when(e.scheduledAt as Date, new Date((e.scheduledAt as Date).getTime() + 30 * MIN), e.room),
        link: `/app/evaluations/${e.id}`,
        recipients: () => [e.evaluatorEmail],
      })),
  ];

  // Deadlines need the whole roster: read it only when a reminder is due, the daily quota is small.
  const deadlines = [edition.dates.registrationDeadline, edition.dates.sheetDeadline];
  if (deadlines.some((d) => d && offsets.some((o) => isDue(d, o)))) {
    const p = await loadPeople();
    for (const n of deadlineNotices(edition, p.roster, p.teams))
      activities.push({
        key: n.key,
        title: n.title,
        start: n.at,
        body: `${formatDate(n.at)} · ${n.body}`,
        link: n.link,
        everyDevice: true,
        recipients: () => n.recipients,
      });
  }

  for (const a of activities) {
    for (const offset of offsets) {
      if (!isDue(a.start, offset)) continue;
      const title = `Rappel (${offsetText(offset)}) : ${a.title}`;
      const { body } = a;
      const byMail = mailsReminder(EMAIL_REMINDERS, offset, offsets);
      if (DRY_RUN) {
        console.log(`[dry-run] rappel « ${title} »`);
        if (byMail) await email(eid, await a.recipients(), title, body, a.link, 'reminder');
        continue;
      }
      // Claim the reminder first: two overlapping runs never send it twice.
      try {
        await db
          .doc(`reminderLog/${eid}__${a.key}__${offset}__${a.start.getTime()}`)
          .create({ at: FieldValue.serverTimestamp(), editionId: eid });
      } catch (err) {
        if ((err as { code?: number }).code === 6) continue; // ALREADY_EXISTS
        throw err;
      }
      const recipients = await a.recipients();
      try {
        await push(await devicesOf(recipients, a.everyDevice ? undefined : 'web'), title, body, a.link, 'reminder');
      } catch (err) {
        console.error(`Échec du rappel ${a.key}`, err);
      }
      if (byMail) await email(eid, recipients, title, body, a.link, 'reminder');
      stats.reminders += 1;
    }
  }
}

/** Reminder claims and error reports are useless after 30 days. */
async function cleanUp(): Promise<void> {
  if (DRY_RUN) return;
  const limit = new Date(Date.now() - 30 * 1440 * MIN);
  for (const [path, field] of [
    ['reminderLog', 'at'],
    ['errorReports', 'createdAt'],
  ]) {
    const old = await db.collection(path).where(field, '<', limit).limit(400).get();
    await Promise.all(old.docs.map((d) => d.ref.delete()));
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  if (!APP_URL) console.warn('APP_URL non défini : les liens des notifications web ne seront pas absolus.');
  await processQueue();
  await processReminders();
  await cleanUp();
  console.log(
    `File : ${stats.queued} notification(s), ${stats.expired} trop ancienne(s) · push : ${stats.pushed} envoyé(s), ${stats.pushFailed} échec(s), ${stats.devicesRemoved} appareil(s) retiré(s) · e-mails : ${stats.emailed} envoyé(s), ${stats.emailFailed} échec(s) · rappels : ${stats.reminders}${DRY_RUN ? ' (simulation)' : ''}`,
  );
  // A failed run makes GitHub warn the owner of the repository: the mail account needs attention.
  if (stats.emailFailed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

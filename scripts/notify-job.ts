/**
 * Notification job, run by GitHub Actions on a schedule (.github/workflows/notify.yml).
 * The app writes notifications to `notificationQueue`; this job, which holds the
 * only credentials allowed to send, delivers them. Nothing here runs on Firebase:
 * the project stays on the free Spark plan (no Cloud Functions).
 *
 *  1. Queue: every notification with `sentAt == null` is pushed (FCM) to the
 *     recipients' devices, optionally e-mailed (SMTP), then stamped `sentAt`.
 *     Tokens that FCM reports as dead are deleted.
 *  2. Web reminders: the Android app schedules its own local reminders; for the
 *     PWA this job pushes them (24 h / 1 h before by default, per edition
 *     settings). `reminderLog` guarantees each reminder is sent once.
 *
 * Environment:
 *   GOOGLE_APPLICATION_CREDENTIALS  path to a service account key (or FIREBASE_SERVICE_ACCOUNT = its JSON)
 *   APP_URL                         public URL of the PWA, e.g. https://sesame-challenge-prod.web.app
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM   optional e-mail channel
 *   EMAIL_KINDS                     notification kinds also sent by e-mail (default: broadcast)
 *   REMINDER_WINDOW_MINUTES         how late a reminder may still go out (default 40, > schedule interval)
 *   DRY_RUN=1                       log what would be sent, write nothing
 *   TZ=Africa/Tunis                 dates in messages are formatted in this time zone
 *
 * Run locally: npm run notify (with the variables above).
 */
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';

import { workshopRecipients } from '../src/app/domain/audience';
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

const env = (name: string): string => process.env[name]?.trim() ?? '';
const DRY_RUN = env('DRY_RUN') === '1';
const APP_URL = env('APP_URL').replace(/\/$/, '');
const EMAIL_KINDS = new Set((env('EMAIL_KINDS') || 'broadcast').split(',').map((k) => k.trim()));
const WINDOW_MIN = Number(env('REMINDER_WINDOW_MINUTES') || 40);
const MAX_QUEUE = 200;
const MIN = 60_000;

const serviceAccount = env('FIREBASE_SERVICE_ACCOUNT');
initializeApp({ credential: serviceAccount ? cert(JSON.parse(serviceAccount)) : applicationDefault() });
const db = getFirestore();
const messaging = getMessaging();

const stats = { queued: 0, pushed: 0, pushFailed: 0, devicesRemoved: 0, emailed: 0, reminders: 0 };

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

const absolute = (link: string | null | undefined) => (APP_URL ? `${APP_URL}${link || '/app/inbox'}` : '');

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

const DEAD_TOKEN = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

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

/** E-mails in blind copy, by 50 (SMTP providers limit recipients per message). */
async function email(everyone: readonly string[], title: string, body: string, link: string | null): Promise<void> {
  // Demo accounts (seed-beta.ts) use the reserved .test domain: sending there would only bounce.
  const recipients = everyone.filter((e) => !e.endsWith('.test'));
  const transport = await getMailer();
  if (!transport || recipients.length === 0) return;
  const url = absolute(link);
  const text = `${body}${url ? `\n\nOuvrir l’application : ${url}` : ''}\n\n— Challenge d’Entreprendre, Université SESAME`;
  for (const group of chunk(recipients, 50)) {
    if (DRY_RUN) {
      console.log(`[dry-run] e-mail « ${title} » → ${group.length} destinataire(s)`);
      continue;
    }
    await transport.sendMail({ from: env('SMTP_FROM'), to: env('SMTP_FROM'), bcc: group, subject: title, text });
    stats.emailed += group.length;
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
    let failed = false;
    try {
      if (channels.includes('push')) await push(await devicesOf(recipients), n.title, n.body, n.link, n.kind);
      if (channels.includes('email') && EMAIL_KINDS.has(n.kind)) await email(recipients, n.title, n.body, n.link);
    } catch (err) {
      failed = true;
      console.error(`Échec de l’envoi ${doc.id}`, err);
    }
    stats.queued += 1;
    // A failed send is not retried forever: it is stamped with its error (visible in the console).
    if (!DRY_RUN) await doc.ref.update({ sentAt: FieldValue.serverTimestamp(), ...(failed ? { error: true } : {}) });
  }
}

// ── 2. Web reminders ───────────────────────────────────────────────────────

interface Activity {
  key: string;
  title: string;
  start: Date;
  end: Date;
  place: string;
  link: string;
  recipients: () => Promise<string[]> | string[];
}

function offsetText(minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? 'demain' : `dans ${minutes / 1440} jours`;
  if (minutes % 60 === 0) return `dans ${minutes / 60} h`;
  return `dans ${minutes} min`;
}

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
      end: w.end,
      place: w.room,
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
      end: b.end,
      place: b.location,
      link: '/app/slots',
      recipients: () => [...(b.teamEmails ?? [b.bookedByEmail]), b.expertEmail],
    })),
    ...evaluations
      .filter((e) => !e.locked && e.status !== 'evaluator_absent' && e.scheduledAt)
      .map((e) => ({
        key: `evaluation_${e.id}`,
        title: `Évaluation — ${e.teamName}`,
        start: e.scheduledAt as Date,
        end: new Date((e.scheduledAt as Date).getTime() + 30 * MIN),
        place: e.room,
        link: `/app/evaluations/${e.id}`,
        recipients: () => [e.evaluatorEmail],
      })),
  ];

  for (const a of activities) {
    for (const offset of offsets) {
      const due = a.start.getTime() - offset * MIN;
      if (due > now.getTime() + 2 * MIN || due <= now.getTime() - WINDOW_MIN * MIN) continue;
      const title = `Rappel (${offsetText(offset)}) : ${a.title}`;
      const body = `${formatDate(a.start, 'range', a.end)}${a.place ? ' · ' + a.place : ''}`;
      if (DRY_RUN) {
        console.log(`[dry-run] rappel « ${title} »`);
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
      await push(await devicesOf(await a.recipients(), 'web'), title, body, a.link, 'reminder');
      stats.reminders += 1;
    }
  }

  // Housekeeping: reminder claims older than 30 days.
  if (!DRY_RUN) {
    const old = await db
      .collection('reminderLog')
      .where('at', '<', new Date(now.getTime() - 30 * 1440 * MIN))
      .limit(400)
      .get();
    await Promise.all(old.docs.map((d) => d.ref.delete()));
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  if (!APP_URL) console.warn('APP_URL non défini : les liens des notifications web ne seront pas absolus.');
  await processQueue();
  await processReminders();
  console.log(
    `File : ${stats.queued} notification(s) · push : ${stats.pushed} envoyé(s), ${stats.pushFailed} échec(s), ${stats.devicesRemoved} appareil(s) retiré(s) · e-mails : ${stats.emailed} · rappels : ${stats.reminders}${DRY_RUN ? ' (simulation)' : ''}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

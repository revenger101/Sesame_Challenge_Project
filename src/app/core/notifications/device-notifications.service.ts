import { effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { deleteDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { hashToInt } from '../../domain/ids';
import { formatDate } from '../../shared/format';
import { AgendaService, type AgendaItem } from '../data/agenda.service';
import { refs } from '../data/refs';
import { APP_ENV, FIREBASE_APP, FIRESTORE } from '../firebase/firebase.providers';
import { SessionService } from '../session/session.service';
import { UiService } from '../ui/ui.service';

export type PushState = 'unsupported' | 'unconfigured' | 'prompt' | 'granted' | 'denied';

const REMINDERS_KEY = 'challenge.reminders';
/** The system question was already shown once: later, only the button of the profile asks. */
const ASKED_KEY = 'challenge.pushAsked';
const SCHEDULED_KEY = 'challenge.reminderIds';
/** The home page first, then the question of the system over it. */
const ASK_AFTER_MS = 1500;
/**
 * Android delivers an ordinary reminder up to an hour late: "1 h before" is aimed half
 * an hour earlier, and comes between 1 h 30 and 30 min before the activity.
 */
const EARLY_MS = 30 * 60_000;
const ANDROID_CHANNEL = 'challenge';
/** iOS keeps 64 pending local notifications; stay under it everywhere. */
const MAX_REMINDERS = 60;
const FORGET_MS = 3000;
/** The sources of the agenda arrive one after the other: one change instead of five. */
const RESCHEDULE_AFTER_MS = 1500;
const HORIZON_MS = 30 * 86_400_000;

function offsetLabel(minutes: number, exact: boolean): string {
  if (minutes < 1440 && !exact) return 'Bientôt';
  if (minutes % 1440 === 0) return minutes === 1440 ? 'Demain' : `Dans ${minutes / 1440} jours`;
  if (minutes % 60 === 0) return `Dans ${minutes / 60} h`;
  return `Dans ${minutes} min`;
}

/**
 * Push notifications and local reminders on this device.
 *
 *  - Android: Capacitor push (FCM) + local notifications 24 h / 1 h before each
 *    activity of the personal agenda (offsets set by the coordinator).
 *  - Web/PWA: FCM web push when the browser allows it and a VAPID key is
 *    configured; reminders for web devices are sent by the GitHub Actions job.
 *
 * Device tokens are stored in `users/{uid}/devices/{token}` with the email,
 * which the push job uses to address the notification queue.
 */
@Injectable({ providedIn: 'root' })
export class DeviceNotificationsService {
  private readonly session = inject(SessionService);
  private readonly agenda = inject(AgendaService);
  private readonly db = inject(FIRESTORE);
  private readonly app = inject(FIREBASE_APP);
  private readonly env = inject(APP_ENV);
  private readonly router = inject(Router);
  private readonly ui = inject(UiService);
  private readonly injector = inject(Injector);

  readonly native = Capacitor.isNativePlatform();
  readonly pushState = signal<PushState>('unsupported');
  /** Android 12+: without this permission, a reminder may come up to an hour late. */
  readonly exactReminders = signal(false);
  readonly remindersEnabled = signal(localStorage.getItem(REMINDERS_KEY) !== 'off');

  private registeredFor: string | null = null;
  private currentToken: string | null = null;
  private lastSignature = '';
  private started = false;
  private listening = false;
  private updating = Promise.resolve();
  private rescheduleTimer?: ReturnType<typeof setTimeout>;

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.initPushState();
    this.session.onBeforeSignOut(() => this.forgetDevice());
    if (this.native) void this.attachNativeListeners();

    // Android: asks once, after the sign-in (before, people do not know what for).
    if (this.native)
      effect(
        () => {
          if (this.session.status() !== 'ready' || this.pushState() !== 'prompt') return;
          if (localStorage.getItem(ASKED_KEY)) return;
          localStorage.setItem(ASKED_KEY, 'yes');
          setTimeout(() => void this.enablePush(), ASK_AFTER_MS);
        },
        { injector: this.injector },
      );

    // Registers this device for the signed-in person (once per account).
    effect(
      () => {
        const ready = this.session.status() === 'ready';
        const uid = this.session.user()?.uid ?? null;
        const state = this.pushState();
        untracked(() => {
          if (ready && uid && state === 'granted' && this.registeredFor !== uid) void this.register(uid);
        });
      },
      { injector: this.injector },
    );

    // Local reminders (native only): rescheduled whenever the agenda changes.
    if (this.native)
      effect(
        () => {
          const status = this.session.status();
          const items = this.agenda.items();
          const offsets = this.session.edition()?.reminderOffsetsMinutes ?? [];
          const enabled = this.remindersEnabled() && status === 'ready';
          // Re-run once a permission is granted.
          this.pushState();
          const exact = this.exactReminders();
          clearTimeout(this.rescheduleTimer);
          // An agenda still loading looks empty: the reminders would all be cancelled.
          if (status === 'loading' || (status === 'ready' && !this.agenda.complete())) return;
          this.rescheduleTimer = setTimeout(
            () => void this.reschedule(enabled ? items : [], offsets, exact),
            RESCHEDULE_AFTER_MS,
          );
        },
        { injector: this.injector },
      );
  }

  /** Called from a user gesture (profile page): asks the OS/browser for permission. */
  async enablePush(): Promise<void> {
    try {
      if (this.native) {
        // The same permission covers the local reminders.
        await PushNotifications.requestPermissions();
        await this.readNativeState();
      } else if ('Notification' in window) {
        const permission = await Notification.requestPermission();
        this.pushState.set(permission === 'granted' ? 'granted' : permission === 'denied' ? 'denied' : 'prompt');
      }
      if (this.pushState() === 'denied')
        void this.ui.toast('Notifications refusées : modifiez l’autorisation dans les réglages.', 'warning');
    } catch (err) {
      void this.ui.error(err);
    }
  }

  /** Opens the Android page of this permission: never without being asked to. */
  async askExactReminders(): Promise<void> {
    await LocalNotifications.changeExactNotificationSetting();
    await this.readNativeState();
  }

  setRemindersEnabled(on: boolean): void {
    localStorage.setItem(REMINDERS_KEY, on ? 'on' : 'off');
    this.remindersEnabled.set(on);
  }

  private async initPushState(): Promise<void> {
    if (this.native) {
      await this.readNativeState();
      // The person may come back from the settings of the phone.
      await App.addListener('resume', () => void this.readNativeState());
      return;
    }
    const { isSupported } = await import('firebase/messaging');
    if (!(await isSupported().catch(() => false)) || !('Notification' in window)) {
      this.pushState.set('unsupported');
    } else if (!this.env.vapidKey) {
      this.pushState.set('unconfigured');
    } else {
      const p = Notification.permission;
      this.pushState.set(p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt');
    }
  }

  private async readNativeState(): Promise<void> {
    const [{ receive }, { exact_alarm: exact }] = await Promise.all([
      PushNotifications.checkPermissions(),
      LocalNotifications.checkExactNotificationSetting(),
    ]);
    this.exactReminders.set(exact === 'granted');
    this.pushState.set(receive === 'granted' ? 'granted' : receive === 'denied' ? 'denied' : 'prompt');
  }

  private async register(uid: string): Promise<void> {
    this.registeredFor = uid;
    try {
      if (this.native) {
        await PushNotifications.createChannel({
          id: ANDROID_CHANNEL,
          name: 'Challenge',
          importance: 4,
          visibility: 1,
        }).catch(() => undefined);
        await PushNotifications.register(); // token arrives in the "registration" listener
      } else {
        await this.registerWeb();
      }
    } catch (err) {
      this.registeredFor = null;
      console.warn('Push registration failed', err);
    }
  }

  private async registerWeb(): Promise<void> {
    if (!this.env.vapidKey) return;
    const { getMessaging, getToken, onMessage } = await import('firebase/messaging');
    // The service worker needs the Firebase config: passed in its URL.
    const config = encodeURIComponent(JSON.stringify(this.env.firebase));
    const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?config=${config}`, {
      scope: '/firebase-cloud-messaging-push-scope',
    });
    const messaging = getMessaging(this.app);
    const token = await getToken(messaging, { vapidKey: this.env.vapidKey, serviceWorkerRegistration: registration });
    await this.saveToken(token, 'web');
    // Once: the next person on this device signs in without reloading the page.
    if (this.listening) return;
    this.listening = true;
    onMessage(messaging, (payload) =>
      this.announce(payload.notification?.title, payload.notification?.body, payload.data?.['link']),
    );
  }

  private async attachNativeListeners(): Promise<void> {
    await PushNotifications.addListener(
      'registration',
      (token) => void this.saveToken(token.value, Capacitor.getPlatform()),
    );
    await PushNotifications.addListener('registrationError', (err) => console.warn('Push registration error', err));
    await PushNotifications.addListener('pushNotificationReceived', (n) => {
      this.announce(n.title, n.body, (n.data as { link?: string } | undefined)?.link);
    });
    await PushNotifications.addListener('pushNotificationActionPerformed', (action) =>
      this.open((action.notification.data as { link?: string } | undefined)?.link),
    );
    await LocalNotifications.addListener('localNotificationActionPerformed', (action) =>
      this.open((action.notification.extra as { link?: string } | undefined)?.link),
    );
  }

  /** The app is open: the system shows nothing, the app does. */
  private announce(title = 'Notification', body?: string, link?: string): void {
    void this.ui.notice(body ? `${title} — ${body}` : title, () => this.open(link));
  }

  private open(link: string | undefined): void {
    if (link?.startsWith('/app')) void this.router.navigateByUrl(link);
  }

  private async saveToken(token: string, platform: string): Promise<void> {
    const uid = this.session.user()?.uid;
    const email = this.session.email();
    if (!uid || !email || !token) return;
    this.currentToken = token;
    await setDoc(
      refs.device(this.db, uid, token),
      { token, platform, email, editionId: this.session.editionId(), updatedAt: serverTimestamp() },
      { merge: true },
    ).catch((err) => console.warn('Device token not saved', err));
  }

  /** On sign-out the device stops receiving the previous person's notifications. */
  private async forgetDevice(): Promise<void> {
    const uid = this.session.user()?.uid;
    const token = this.currentToken;
    this.registeredFor = null;
    this.currentToken = null;
    clearTimeout(this.rescheduleTimer);
    if (this.native) await this.reschedule([], [], false);
    if (!uid || !token) return;
    // Both ways: without network, the first one only reaches the server at the next sign-in.
    const forgotten = Promise.allSettled([deleteDoc(refs.device(this.db, uid, token)), this.dropToken()]);
    // Without network neither may ever answer: signing out must not wait for them.
    await Promise.race([forgotten, new Promise((resolve) => setTimeout(resolve, FORGET_MS))]);
  }

  /** The address of this device stops working; the next sign-in asks for a new one. */
  private async dropToken(): Promise<void> {
    if (this.native) {
      await PushNotifications.unregister();
    } else {
      const { deleteToken, getMessaging } = await import('firebase/messaging');
      await deleteToken(getMessaging(this.app));
    }
  }

  /** One at a time: each update starts from the list the previous one has written. */
  private reschedule(...args: Parameters<DeviceNotificationsService['updateReminders']>): Promise<void> {
    return (this.updating = this.updating.then(() => this.updateReminders(...args)));
  }

  private async updateReminders(
    items: readonly AgendaItem[],
    offsets: readonly number[],
    exact: boolean,
  ): Promise<void> {
    const now = Date.now();
    const wanted: LocalNotificationSchema[] = [];
    const previous: number[] = JSON.parse(localStorage.getItem(SCHEDULED_KEY) ?? '[]');
    const underway: number[] = [];
    for (const item of items) {
      for (const offset of offsets) {
        const due = item.start.getTime() - offset * 60_000;
        if (due <= now + 5_000 || due > now + HORIZON_MS) continue;
        const id = hashToInt(`${item.key}:${offset}:${item.start.getTime()}`);
        let at = due;
        if (!exact && offset < 1440) {
          if (due - EARLY_MS > now + 5_000) at = due - EARLY_MS;
          else if (previous.includes(id)) {
            underway.push(id); // shown already, or about to be: not a second time
            continue;
          }
        }
        wanted.push({
          id,
          channelId: ANDROID_CHANNEL,
          title: `${offsetLabel(offset, exact)} : ${item.title}`,
          body: `${formatDate(item.start, 'range', item.end)}${item.location ? ' · ' + item.location : ''}`,
          schedule: { at: new Date(at), allowWhileIdle: true },
          // "true" without the permission would send the person to the settings of the phone.
          isExactNotification: exact,
          extra: { link: item.link },
        });
      }
    }
    wanted.sort((a, b) => a.schedule!.at!.getTime() - b.schedule!.at!.getTime());
    const selected = wanted.slice(0, MAX_REMINDERS);
    const signature = [exact, ...selected.map((n) => `${n.id}@${n.schedule!.at!.getTime()}`)].join(',');
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;

    try {
      if (selected.length > 0) {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') {
          this.lastSignature = ''; // retried once the permission is granted
          return;
        }
        // Same id = replaced. First the new ones, then the cancellations: Android may
        // close the app at any moment, and a reminder must not be lost in between.
        await LocalNotifications.schedule({ notifications: selected });
      }
      const kept = [...underway, ...selected.map((n) => n.id)];
      localStorage.setItem(SCHEDULED_KEY, JSON.stringify([...new Set([...previous, ...kept])]));
      const dropped = previous.filter((id) => !kept.includes(id));
      if (dropped.length > 0) await LocalNotifications.cancel({ notifications: dropped.map((id) => ({ id })) });
      localStorage.setItem(SCHEDULED_KEY, JSON.stringify(kept));
    } catch (err) {
      console.warn('Reminders not scheduled', err);
      this.lastSignature = '';
    }
  }
}

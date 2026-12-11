import { effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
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
const SCHEDULED_KEY = 'challenge.reminderIds';
const ANDROID_CHANNEL = 'challenge';
/** iOS keeps 64 pending local notifications; stay under it everywhere. */
const MAX_REMINDERS = 60;
const HORIZON_MS = 30 * 86_400_000;

function offsetLabel(minutes: number): string {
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
  readonly remindersEnabled = signal(localStorage.getItem(REMINDERS_KEY) !== 'off');

  private registeredFor: string | null = null;
  private currentToken: string | null = null;
  private lastSignature = '';
  private started = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.initPushState();
    this.session.onBeforeSignOut(() => this.forgetDevice());
    if (this.native) void this.attachNativeListeners();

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
    effect(
      () => {
        const items = this.agenda.items();
        const offsets = this.session.edition()?.reminderOffsetsMinutes ?? [];
        const enabled = this.remindersEnabled() && this.session.status() === 'ready';
        this.pushState(); // re-run once the permission is granted
        untracked(() => {
          if (this.native) void this.reschedule(enabled ? items : [], offsets);
        });
      },
      { injector: this.injector },
    );
  }

  /** Called from a user gesture (profile page): asks the OS/browser for permission. */
  async enablePush(): Promise<void> {
    try {
      if (this.native) {
        const result = await PushNotifications.requestPermissions();
        await LocalNotifications.requestPermissions();
        this.pushState.set(result.receive === 'granted' ? 'granted' : 'denied');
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

  setRemindersEnabled(on: boolean): void {
    localStorage.setItem(REMINDERS_KEY, on ? 'on' : 'off');
    this.remindersEnabled.set(on);
  }

  private async initPushState(): Promise<void> {
    if (this.native) {
      const status = await PushNotifications.checkPermissions();
      this.pushState.set(status.receive === 'granted' ? 'granted' : status.receive === 'denied' ? 'denied' : 'prompt');
      if (status.receive === 'prompt' || status.receive === 'prompt-with-rationale') {
        // Android 13+: ask once at start, as the work plan requires reminders.
        await this.enablePush();
      }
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
    onMessage(messaging, (payload) => {
      const title = payload.notification?.title ?? 'Notification';
      void this.ui.toast(
        `${title}${payload.notification?.body ? ' — ' + payload.notification.body : ''}`,
        'primary',
        5000,
      );
    });
  }

  private async attachNativeListeners(): Promise<void> {
    await PushNotifications.addListener(
      'registration',
      (token) => void this.saveToken(token.value, Capacitor.getPlatform()),
    );
    await PushNotifications.addListener('registrationError', (err) => console.warn('Push registration error', err));
    await PushNotifications.addListener('pushNotificationReceived', (n) => {
      void this.ui.toast(`${n.title ?? 'Notification'}${n.body ? ' — ' + n.body : ''}`, 'primary', 5000);
    });
    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const link = (action.notification.data as { link?: string } | undefined)?.link;
      if (link?.startsWith('/app')) void this.router.navigateByUrl(link);
    });
    await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const link = (action.notification.extra as { link?: string } | undefined)?.link;
      if (link?.startsWith('/app')) void this.router.navigateByUrl(link);
    });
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
    if (uid && this.currentToken) await deleteDoc(refs.device(this.db, uid, this.currentToken)).catch(() => undefined);
    this.registeredFor = null;
    this.currentToken = null;
    if (this.native) await this.reschedule([], []);
  }

  private async reschedule(items: readonly AgendaItem[], offsets: readonly number[]): Promise<void> {
    const now = Date.now();
    const wanted: LocalNotificationSchema[] = [];
    for (const item of items) {
      for (const offset of offsets) {
        const at = item.start.getTime() - offset * 60_000;
        if (at <= now + 5_000 || at > now + HORIZON_MS) continue;
        wanted.push({
          id: hashToInt(`${item.key}:${offset}:${item.start.getTime()}`),
          channelId: ANDROID_CHANNEL,
          title: `${offsetLabel(offset)} : ${item.title}`,
          body: `${formatDate(item.start, 'range', item.end)}${item.location ? ' · ' + item.location : ''}`,
          schedule: { at: new Date(at), allowWhileIdle: true },
          extra: { link: item.link },
        });
      }
    }
    wanted.sort((a, b) => a.schedule!.at!.getTime() - b.schedule!.at!.getTime());
    const selected = wanted.slice(0, MAX_REMINDERS);
    const signature = selected.map((n) => `${n.id}@${n.schedule!.at!.getTime()}`).join(',');
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;

    try {
      const previous: number[] = JSON.parse(localStorage.getItem(SCHEDULED_KEY) ?? '[]');
      if (previous.length > 0) await LocalNotifications.cancel({ notifications: previous.map((id) => ({ id })) });
      localStorage.setItem(SCHEDULED_KEY, '[]');
      if (selected.length === 0) return;
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        this.lastSignature = ''; // retried once the permission is granted
        return;
      }
      await LocalNotifications.schedule({ notifications: selected });
      localStorage.setItem(SCHEDULED_KEY, JSON.stringify(selected.map((n) => n.id)));
    } catch (err) {
      console.warn('Reminders not scheduled', err);
      this.lastSignature = '';
    }
  }
}

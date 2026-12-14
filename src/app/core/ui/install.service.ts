import { computed, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export type InstallPlatform = 'ios' | 'android' | 'desktop';

/** Chromium's install event, absent from the DOM typings. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const HIDDEN_KEY = 'challenge.installHint';

export function detectPlatform(userAgent: string, touchPoints: number): InstallPlatform {
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios';
  // iPadOS introduces itself as a Mac; no Mac has a touch screen.
  if (/Macintosh/.test(userAgent) && touchPoints > 1) return 'ios';
  return /Android/.test(userAgent) ? 'android' : 'desktop';
}

/**
 * Installing the web app on the home screen. Chrome and Edge offer a real
 * prompt; iPhones do not, and only deliver push notifications to the installed
 * app, hence the help page (/installer) and the card on the home page.
 */
@Injectable({ providedIn: 'root' })
export class InstallService {
  readonly platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);

  /** Already the installed app (or the Android package). */
  readonly installed = signal(
    Capacitor.isNativePlatform() ||
      matchMedia('(display-mode: standalone)').matches ||
      (navigator as { standalone?: boolean }).standalone === true,
  );

  private readonly event = signal<InstallPromptEvent | null>(null);
  private readonly hidden = signal(localStorage.getItem(HIDDEN_KEY) === 'off');

  /** The browser can install the app right now, in one tap. */
  readonly canPrompt = computed(() => this.event() !== null && !this.installed());

  /** Suggested on the home page: on phones, or wherever one tap is enough. */
  readonly suggested = computed(
    () => !this.installed() && !this.hidden() && (this.platform !== 'desktop' || this.canPrompt()),
  );

  listen(): void {
    addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault(); // we show our own button, at a better time
      this.event.set(event as InstallPromptEvent);
    });
    addEventListener('appinstalled', () => {
      this.event.set(null);
      this.installed.set(true);
    });
  }

  /** Opens the browser's install dialog. Resolves to true when the person accepts. */
  async prompt(): Promise<boolean> {
    const event = this.event();
    if (!event) return false;
    this.event.set(null); // an event can be used once
    await event.prompt();
    return (await event.userChoice).outcome === 'accepted';
  }

  hideSuggestion(): void {
    localStorage.setItem(HIDDEN_KEY, 'off');
    this.hidden.set(true);
  }
}

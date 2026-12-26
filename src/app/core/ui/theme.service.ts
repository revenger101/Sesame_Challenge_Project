import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

export type ThemeChoice = 'system' | 'light' | 'dark';

const THEME_KEY = 'challenge.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Light or dark appearance. By default the app follows the phone's setting;
 * « Moi » lets each person force « Clair » or « Sombre » on this device.
 *
 * The colours themselves are tokens in theme/variables.scss: this service only
 * sets html.theme-light / html.theme-dark and the Android status bar icons.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly media = window.matchMedia?.(DARK_QUERY);
  private readonly systemDark = signal(this.media?.matches ?? false);

  readonly choice = signal<ThemeChoice>(readChoice());
  readonly dark = computed(() => {
    const choice = this.choice();
    return choice === 'dark' || (choice === 'system' && this.systemDark());
  });

  constructor() {
    const onChange = (event: MediaQueryListEvent): void => {
      this.systemDark.set(event.matches);
      this.apply();
    };
    this.media?.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener('change', onChange));
  }

  /** Called once at start-up, before the first page is drawn. */
  start(): void {
    this.apply();
  }

  set(choice: ThemeChoice): void {
    this.choice.set(choice);
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
    this.apply();
  }

  private apply(): void {
    const root = document.documentElement.classList;
    const choice = this.choice();
    root.toggle('theme-light', choice === 'light');
    root.toggle('theme-dark', choice === 'dark');
    if (Capacitor.isNativePlatform()) {
      // "Dark" style = light icons, for a dark background.
      void SystemBars.setStyle({ style: this.dark() ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(
        () => undefined,
      );
    }
  }
}

function readChoice(): ThemeChoice {
  const stored = localStorage.getItem(THEME_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

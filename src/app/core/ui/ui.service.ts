import { DOCUMENT, inject, Injectable } from '@angular/core';
import { ActionSheetController, AlertController, LoadingController, ToastController } from '@ionic/angular';

import { errorMessage } from '../i18n/fr';

export type ToastColor = 'success' | 'danger' | 'warning' | 'dark' | 'primary';

/** Toasts, confirmations, prompts and a busy wrapper shared by every page. */
@Injectable({ providedIn: 'root' })
export class UiService {
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly loading = inject(LoadingController);
  private readonly document = inject(DOCUMENT);

  async toast(message: string, color: ToastColor = 'dark', duration = 2800): Promise<void> {
    const t = await this.toasts.create({
      message,
      color,
      duration,
      position: 'bottom',
      positionAnchor: this.bottomBar(),
      buttons: [{ icon: 'close', role: 'cancel' }],
    });
    await t.present();
  }

  /** A notification received while the app is open, with a button to see it. */
  async notice(message: string, open: () => void): Promise<void> {
    const t = await this.toasts.create({
      message,
      color: 'primary',
      duration: 8000,
      position: 'bottom',
      positionAnchor: this.bottomBar(),
      buttons: [
        { text: 'Voir', handler: open },
        { icon: 'close', role: 'cancel' },
      ],
    });
    await t.present();
  }

  /** Toasts sit above the page's action bar or, on phones, the tab bar: never on them. */
  private bottomBar(): HTMLElement | undefined {
    const footers = this.document.querySelectorAll<HTMLElement>('.ion-page:not(.ion-page-hidden) > ion-footer');
    const bar = [...footers].at(-1) ?? this.document.getElementById('app-tabbar');
    return bar && bar.offsetParent !== null ? bar : undefined;
  }

  success(message: string): Promise<void> {
    return this.toast(message, 'success');
  }

  error(err: unknown): Promise<void> {
    return this.toast(errorMessage(err), 'danger', 4500);
  }

  async confirm(options: {
    header: string;
    message?: string;
    confirmText?: string;
    destructive?: boolean;
  }): Promise<boolean> {
    const alert = await this.alerts.create({
      header: options.header,
      message: options.message,
      buttons: [
        { text: 'Annuler', role: 'cancel' },
        {
          text: options.confirmText ?? 'Confirmer',
          role: 'confirm',
          cssClass: options.destructive ? 'alert-danger' : undefined,
        },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'confirm';
  }

  /** Menu of the ⋯ buttons, opened from the bottom of the screen. Returns the chosen value or null. */
  async menu<T extends string>(options: {
    header?: string;
    items: readonly { value: T; label: string; icon?: string; destructive?: boolean }[];
  }): Promise<T | null> {
    const sheet = await this.sheets.create({
      header: options.header,
      buttons: [
        ...options.items.map((i) => ({
          text: i.label,
          icon: i.icon,
          role: i.destructive ? 'destructive' : undefined,
          data: i.value,
        })),
        { text: 'Annuler', role: 'cancel' },
      ],
    });
    await sheet.present();
    const { role, data } = await sheet.onDidDismiss<T>();
    return role === 'cancel' || role === 'backdrop' || data === undefined ? null : data;
  }

  /** Asks for a text (e.g. the reason of a reopening). Returns null when cancelled. */
  async prompt(options: {
    header: string;
    message?: string;
    placeholder?: string;
    value?: string;
    required?: boolean;
    multiline?: boolean;
  }): Promise<string | null> {
    const alert = await this.alerts.create({
      header: options.header,
      message: options.message,
      inputs: [
        {
          name: 'value',
          type: options.multiline ? 'textarea' : 'text',
          placeholder: options.placeholder,
          value: options.value,
        },
      ],
      buttons: [
        { text: 'Annuler', role: 'cancel' },
        {
          text: 'Valider',
          role: 'confirm',
          handler: (data: { value: string }) => !options.required || !!data.value?.trim(),
        },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values: { value: string } }>();
    return role === 'confirm' ? (data?.values.value ?? '').trim() : null;
  }

  /** Lets the user pick one option (radio list). Returns null when cancelled. */
  async choose<T extends string>(options: {
    header: string;
    message?: string;
    choices: readonly { value: T; label: string }[];
    value?: T;
  }): Promise<T | null> {
    const alert = await this.alerts.create({
      header: options.header,
      message: options.message,
      inputs: options.choices.map((c) => ({
        type: 'radio' as const,
        label: c.label,
        value: c.value,
        checked: c.value === options.value,
      })),
      buttons: [
        { text: 'Annuler', role: 'cancel' },
        { text: 'Valider', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values: T }>();
    return role === 'confirm' && data?.values ? data.values : null;
  }

  /**
   * Runs an action with a spinner. Errors are shown as a toast and the result
   * is `undefined`; on success an optional message is shown.
   */
  async busy<T>(
    action: () => Promise<T>,
    options: { message?: string; success?: string } = {},
  ): Promise<T | undefined> {
    const spinner = await this.loading.create({ message: options.message ?? 'Veuillez patienter…' });
    await spinner.present();
    try {
      const result = await action();
      if (options.success) void this.success(options.success);
      return result;
    } catch (err) {
      void this.error(err);
      return undefined;
    } finally {
      await spinner.dismiss();
    }
  }
}

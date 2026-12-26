import { Component, computed, inject, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonIcon } from '@ionic/angular';

import type { ActivityType } from '../core/data/agenda.service';
import { SessionService } from '../core/session/session.service';

import { AvatarComponent } from './ui';
import { wideScreen } from './viewport';

/**
 * Building blocks of the mobile design (design/mocks). Styles: theme/_ds.scss,
 * classes prefixed `ds-` so they never meet the older page styles.
 */

const TYPE_LABELS: Record<ActivityType, string> = {
  event: 'Événement',
  workshop: 'Atelier',
  booking: 'Rendez-vous',
  jury: 'Jury',
  other: 'Autre',
};

/**
 * Name of an activity type with its coloured dot. The text stays in the ink
 * colour: the dot carries the type, the word makes it readable without colour.
 */
@Component({
  selector: 'app-type',
  template: '{{ text() }}',
  host: { class: 'ds-type', '[attr.data-type]': 'type()' },
})
export class TypeLabelComponent {
  readonly type = input.required<ActivityType>();
  /** Shown instead of the type name (a workshop title, « Jury de mi-parcours »). */
  readonly label = input<string>();
  protected readonly text = computed(() => this.label() || TYPE_LABELS[this.type()]);
}

/**
 * Avatar at the end of a page header that opens « Moi » (profile, settings,
 * tools without a tab, sign-out). Phones only: on a computer the side menu
 * shows the same things.
 */
@Component({
  selector: 'app-me-button',
  imports: [RouterLink, AvatarComponent],
  template: `
    <a class="ds-me" routerLink="/app/profile" aria-label="Moi : profil, réglages et déconnexion">
      <app-avatar [name]="session.displayName() || '?'" />
    </a>
  `,
})
export class MeButtonComponent {
  protected readonly session = inject(SessionService);
}

/**
 * Number picker with large − and + buttons, for grading on a phone. The value
 * stays typeable, and the buttons step by `step` inside [min, max].
 */
@Component({
  selector: 'app-stepper',
  imports: [IonIcon],
  template: `
    <div class="ds-stepper" [class.ds-stepper--set]="value() !== null" role="group" [attr.aria-label]="label()">
      <button
        type="button"
        class="ds-stepper__btn"
        [disabled]="disabled() || (value() ?? min()) <= min()"
        [attr.aria-label]="'Retirer ' + step() + ' : ' + label()"
        (click)="bump(-1)"
      >
        <ion-icon name="remove-outline" aria-hidden="true" />
      </button>
      <label class="ds-stepper__value">
        <input
          type="number"
          inputmode="decimal"
          [min]="min()"
          [max]="max()"
          [step]="step()"
          [disabled]="disabled()"
          [value]="value() ?? ''"
          [attr.aria-label]="label() + ', sur ' + max()"
          placeholder="–"
          (change)="typed($any($event.target).value)"
        />
        <small aria-hidden="true">/ {{ max() }}</small>
      </label>
      <button
        type="button"
        class="ds-stepper__btn"
        [disabled]="disabled() || (value() ?? min() - step()) >= max()"
        [attr.aria-label]="'Ajouter ' + step() + ' : ' + label()"
        (click)="bump(1)"
      >
        <ion-icon name="add-outline" aria-hidden="true" />
      </button>
    </div>
  `,
})
export class StepperComponent {
  readonly value = model<number | null>(null);
  readonly label = input.required<string>();
  readonly min = input(0);
  readonly max = input(20);
  readonly step = input(0.5);
  readonly disabled = input(false);

  protected bump(direction: 1 | -1): void {
    const current = this.value();
    // The first tap on + starts from the minimum, on − from the maximum.
    const base = current ?? (direction > 0 ? this.min() - this.step() : this.max() + this.step());
    this.value.set(this.clamp(base + direction * this.step()));
  }

  protected typed(raw: string): void {
    const n = Number(String(raw).replace(',', '.'));
    this.value.set(raw === '' || Number.isNaN(n) ? null : this.clamp(n));
  }

  private clamp(n: number): number {
    const snapped = Math.round(n / this.step()) * this.step();
    return Math.min(this.max(), Math.max(this.min(), Number(snapped.toFixed(2))));
  }
}

/**
 * « ‹ Plus » at the start of the header of a backoffice tool, on a phone: the
 * tools open from the « Plus » tab. A computer has the side menu instead.
 */
@Component({
  selector: 'app-plus-back',
  imports: [IonButtons, IonBackButton],
  host: { slot: 'start' },
  template: `
    @if (!wide()) {
      <ion-buttons><ion-back-button defaultHref="/app/more" text="Plus" aria-label="Retour à Plus" /></ion-buttons>
    }
  `,
})
export class PlusBackComponent {
  protected readonly wide = wideScreen();
}

export const DS = [TypeLabelComponent, MeButtonComponent, StepperComponent, PlusBackComponent] as const;

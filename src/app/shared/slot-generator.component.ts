import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { EditionDates } from '../domain/models';
import { generateSlotTimes, type Interval } from '../domain/overlap';

import { shortDay } from './format';
import { IONIC } from './ionic';
import { SHARED_PIPES } from './pipes';

export interface SlotBatch {
  intervals: Interval[];
  location: string;
}

function at(date: string, time: string): Date | null {
  if (!date || !time) return null;
  const d = new Date(`${date}T${time}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Splits a time range of one day into consecutive slots, skipping those that
 * overlap the expert's existing slots. Used by experts and by the coordinator.
 */
const MAX_DAY_CHIPS = 14;

/** Challenge days from today on, offered as chips when adding slots. */
export function challengeDayChips(dates: EditionDates | undefined, now: Date): Date[] {
  if (!dates?.challengeStart || !dates.challengeEnd) return [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const out: Date[] = [];
  const s = dates.challengeStart;
  const day = new Date(s.getFullYear(), s.getMonth(), s.getDate());
  while (day <= dates.challengeEnd && out.length < MAX_DAY_CHIPS) {
    if (day >= today) out.push(new Date(day));
    day.setDate(day.getDate() + 1);
  }
  return out;
}

@Component({
  selector: 'app-slot-generator',
  imports: [FormsModule, ...IONIC, ...SHARED_PIPES],
  template: `
    <div [class.panel]="!bare()">
      @if (!bare()) {
        <h3>Ajouter des créneaux</h3>
      }
      @if (days().length > 0) {
        <span class="ds-label">Jour</span>
        <div class="ds-chips ds-chips--wrap" role="group" aria-label="Jour">
          @for (d of days(); track d.getTime()) {
            @let key = isoDay(d);
            <button type="button" class="ds-chip" [attr.aria-pressed]="day() === key && !other()" (click)="pick(key)">
              {{ dayLabel(d) }}
            </button>
          }
          <button type="button" class="ds-chip" [attr.aria-pressed]="other()" (click)="other.set(true)">Autre</button>
        </div>
      }
      <div class="slot-form" [class.slot-form--bare]="bare()">
        @if (days().length === 0 || other()) {
          <ion-input fill="outline" label="Jour" labelPlacement="stacked" type="date" [(ngModel)]="day" />
        }
        <ion-input fill="outline" label="De" labelPlacement="stacked" type="time" [(ngModel)]="from" />
        <ion-input fill="outline" label="À" labelPlacement="stacked" type="time" [(ngModel)]="to" />
        @if (showMinutes()) {
          <ion-input
            fill="outline"
            label="Durée (min)"
            labelPlacement="stacked"
            type="number"
            min="15"
            max="240"
            step="5"
            [(ngModel)]="minutes"
          />
        }
        <ion-input
          class="slot-form__place"
          fill="outline"
          label="Lieu"
          labelPlacement="stacked"
          placeholder="Salle, bureau, lien visio…"
          [(ngModel)]="location"
        />
      </div>
      @if (error()) {
        <div class="callout callout--danger">{{ error() }}</div>
      } @else if (preview().length > 0) {
        <p class="small muted">
          {{ preview().length | counted: 'créneau' }} de {{ minutes() }} min :
          @for (i of preview().slice(0, 8); track i.start.getTime()) {
            {{ i.start | frDate: 'time' }}{{ $last ? '' : ',' }}
          }
          {{ preview().length > 8 ? '…' : '' }}
          @if (skipped() > 0) {
            ({{ skipped() | counted: 'ignoré' }} : chevauchement avec des créneaux existants)
          }
        </p>
      } @else if (all().length > 0) {
        <div class="callout callout--warning">
          Rien à créer : {{ all().length | counted: 'créneau existe' : 'créneaux existent' }} déjà ou
          {{ all().length > 1 ? 'chevauchent' : 'chevauche' }} un créneau existant.
        </div>
      } @else if (!day()) {
        <p class="small muted">Choisissez un jour.</p>
      }
      <div class="form-actions">
        <ion-button
          [expand]="bare() ? 'block' : undefined"
          [class.ds-block]="bare()"
          [disabled]="!!error() || preview().length === 0 || disabled()"
          (click)="submit()"
        >
          <ion-icon slot="start" name="add-outline" />{{
            preview().length ? 'Créer ' + (preview().length | counted: 'créneau') : 'Créer les créneaux'
          }}
        </ion-button>
      </div>
    </div>
  `,
})
export class SlotGeneratorComponent {
  readonly existing = input<readonly Interval[]>([]);
  readonly defaultMinutes = input(60);
  readonly disabled = input(false);
  /** Days offered as chips (the Challenge days); « Autre » opens the date field. Empty = date field only. */
  readonly days = input<readonly Date[]>([]);
  /** False when the duration comes from the coordination's settings. */
  readonly showMinutes = input(true);
  /** Without its own panel and title, inside a bottom sheet. */
  readonly bare = input(false);
  readonly defaultLocation = input('');
  readonly generate = output<SlotBatch>();

  protected readonly other = signal(false);

  protected readonly day = signal('');
  protected readonly from = signal('09:00');
  protected readonly to = signal('12:00');
  protected readonly minutes = linkedSignal(() => this.defaultMinutes());
  protected readonly location = linkedSignal(() => this.defaultLocation());

  private readonly range = computed(() => ({ start: at(this.day(), this.from()), end: at(this.day(), this.to()) }));

  protected readonly error = computed(() => {
    const { start, end } = this.range();
    const m = Number(this.minutes());
    if (!this.day()) return null;
    if (!start || !end || end <= start) return 'L’heure de fin doit suivre l’heure de début.';
    if (start.getTime() < Date.now()) return 'Ce créneau horaire est déjà passé.';
    if (!(m >= 15 && m <= 240)) return 'Durée entre 15 et 240 minutes.';
    return null;
  });

  protected readonly all = computed(() => {
    const { start, end } = this.range();
    return start && end && !this.error() ? generateSlotTimes(start, end, Number(this.minutes()), []) : [];
  });

  protected readonly preview = computed(() => {
    const { start, end } = this.range();
    return start && end && !this.error() ? generateSlotTimes(start, end, Number(this.minutes()), this.existing()) : [];
  });

  protected readonly skipped = computed(() => this.all().length - this.preview().length);

  protected readonly dayLabel = shortDay;

  protected isoDay(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  protected pick(key: string): void {
    this.other.set(false);
    this.day.set(key);
  }

  protected submit(): void {
    if (this.error() || this.preview().length === 0) return;
    this.generate.emit({ intervals: this.preview(), location: this.location().trim() });
  }
}

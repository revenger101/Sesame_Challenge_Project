import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { generateSlotTimes, type Interval } from '../domain/overlap';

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
@Component({
  selector: 'app-slot-generator',
  imports: [FormsModule, ...IONIC, ...SHARED_PIPES],
  template: `
    <div class="panel">
      <h3>Ajouter des créneaux</h3>
      <div class="slot-form">
        <ion-input fill="outline" label="Jour" labelPlacement="stacked" type="date" [(ngModel)]="day" />
        <ion-input fill="outline" label="De" labelPlacement="stacked" type="time" [(ngModel)]="from" />
        <ion-input fill="outline" label="À" labelPlacement="stacked" type="time" [(ngModel)]="to" />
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
          {{ preview().length | counted: 'créneau' }} :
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
      }
      <div class="form-actions">
        <ion-button [disabled]="!!error() || preview().length === 0 || disabled()" (click)="submit()">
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
  readonly generate = output<SlotBatch>();

  protected readonly day = signal('');
  protected readonly from = signal('09:00');
  protected readonly to = signal('12:00');
  protected readonly minutes = linkedSignal(() => this.defaultMinutes());
  protected readonly location = signal('');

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

  protected submit(): void {
    if (this.error() || this.preview().length === 0) return;
    this.generate.emit({ intervals: this.preview(), location: this.location().trim() });
  }
}

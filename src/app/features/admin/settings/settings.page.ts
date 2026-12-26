import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { ABSENT_POLICY_LABELS, MISSING_WEEK_POLICY_LABELS, PHASE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { type HasUnsavedChanges, warnOnUnload } from '../../../core/ui/unsaved-changes';
import { validateEditionSettings } from '../../../domain/edition-defaults';
import { canonicalJson } from '../../../domain/json';
import {
  EDITION_PHASES,
  type AbsentPolicy,
  type ColorName,
  type Criterion,
  type Edition,
  type EditionDates,
  type MissingWeekPolicy,
} from '../../../domain/models';
import { settingsImpact, slugId } from '../../../domain/settings-impact';
import { DS } from '../../../shared/ds';
import { fromLocalInput, toLocalInput } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

type Section = 'general' | 'calendar' | 'teams' | 'grading' | 'tracking';
type Draft = Omit<Edition, 'id'>;

const COLORS: readonly { value: ColorName; label: string }[] = [
  { value: 'medium', label: 'Gris' },
  { value: 'primary', label: 'Bleu' },
  { value: 'secondary', label: 'Turquoise' },
  { value: 'tertiary', label: 'Violet' },
  { value: 'success', label: 'Vert' },
  { value: 'warning', label: 'Orange' },
  { value: 'danger', label: 'Rouge' },
];
const DATE_FIELDS: readonly { key: keyof EditionDates; label: string; hint: string }[] = [
  {
    key: 'registrationOpensAt',
    label: 'Ouverture des inscriptions',
    hint: 'Vide = dès le passage en phase « Inscriptions ouvertes ».',
  },
  {
    key: 'registrationDeadline',
    label: 'Date limite d’inscription',
    hint: 'Après cette date, plus de création ni de changement d’équipe.',
  },
  { key: 'sheetDeadline', label: 'Date limite de la fiche projet', hint: 'Vide = même date que les inscriptions.' },
  { key: 'challengeStart', label: 'Début de la semaine du Challenge', hint: '' },
  { key: 'challengeEnd', label: 'Fin de la semaine du Challenge', hint: '' },
];

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
};
const optionalNum = (v: unknown): number | null =>
  v === null || v === undefined || String(v).trim() === '' ? null : num(v);
const round4 = (v: number) => Math.round(v * 10_000) / 10_000;

const SETTING_LABELS: Record<string, string> = {
  name: 'Nom',
  year: 'Année',
  phase: 'Phase',
  programs: 'Formations',
  allowedEmailDomains: 'Domaines',
  dates: 'Dates',
  booking: 'Rendez-vous',
  reminderOffsetsMinutes: 'Rappels',
  teamRules: 'Équipes',
  grading: 'Notation',
  depositStatuses: 'Dépôts',
  finalistsCount: 'Finalistes',
  attendanceAlertThreshold: 'Assiduité',
};

function stripEdition(e: Edition): Draft {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = e;
  return structuredClone(rest);
}

/** Coerces the values typed in the form (inputs may yield strings) and trims texts. */
function normalize(d: Draft): Draft {
  const criteria = (list: Criterion[]): Criterion[] =>
    list.map((c) => ({
      id: c.id.trim(),
      label: c.label.trim(),
      weight: num(c.weight),
      optional: !!c.optional,
      ...(c.description?.trim() ? { description: c.description.trim() } : {}),
    }));
  return {
    ...d,
    name: d.name.trim(),
    year: Math.trunc(num(d.year)),
    programs: d.programs.map((p) => ({ id: p.id.trim(), label: p.label.trim() })),
    allowedEmailDomains: [
      ...new Set(d.allowedEmailDomains.map((x) => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean)),
    ],
    teamRules: {
      ...d.teamRules,
      minSize: Math.trunc(num(d.teamRules.minSize)),
      maxSize: Math.trunc(num(d.teamRules.maxSize)),
      composition: Object.fromEntries(
        Object.entries(d.teamRules.composition).map(([k, r]) => [
          k,
          { min: Math.trunc(num(r.min)), max: Math.trunc(num(r.max)) },
        ]),
      ),
      isolatedTeamSize: {
        min: Math.trunc(num(d.teamRules.isolatedTeamSize.min)),
        max: Math.trunc(num(d.teamRules.isolatedTeamSize.max)),
      },
    },
    grading: {
      ...d.grading,
      weights: {
        week: round4(num(d.grading.weights.week)),
        jury: round4(num(d.grading.weights.jury)),
        individual: round4(num(d.grading.weights.individual)),
        group: round4(num(d.grading.weights.group)),
      },
      groupCriteria: criteria(d.grading.groupCriteria),
      individualCriteria: criteria(d.grading.individualCriteria),
      prizes: d.grading.prizes
        .map((p) => ({ rank: Math.trunc(num(p.rank)), label: p.label.trim(), bonus: num(p.bonus) }))
        .sort((a, b) => a.rank - b.rank),
      maxGrade: num(d.grading.maxGrade),
      decimals: Math.trunc(num(d.grading.decimals)),
    },
    booking: {
      ...d.booking,
      slotMinutes: Math.trunc(num(d.booking.slotMinutes)),
      maxActivePerTeam: optionalNum(d.booking.maxActivePerTeam),
      minLeadMinutes: Math.trunc(num(d.booking.minLeadMinutes)),
      bufferMinutes: Math.trunc(num(d.booking.bufferMinutes)),
    },
    depositStatuses: d.depositStatuses.map((s) => ({ id: s.id.trim(), label: s.label.trim(), color: s.color })),
    finalistsCount: Math.trunc(num(d.finalistsCount)),
    reminderOffsetsMinutes: [...new Set(d.reminderOffsetsMinutes.map((m) => Math.trunc(num(m))))].sort((a, b) => b - a),
    attendanceAlertThreshold: round4(num(d.attendanceAlertThreshold)),
  };
}

function minutesText(m: number): string {
  if (m % 1440 === 0) return `${m / 1440} j`;
  if (m % 60 === 0) return `${m / 60} h`;
  return `${m} min`;
}

@Component({
  selector: 'app-settings',
  host: { '(window:beforeunload)': 'onUnload($event)' },
  imports: [...DS, FormsModule, NgTemplateOutlet, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  styles: `
    .editor-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 8px;
      align-items: start;
      padding: 16px 0;
      border-bottom: 1px solid var(--ink-100);
    }
    .panel__head + .editor-row {
      padding-top: 4px;
    }
    .editor-row:last-child,
    .editor-row:has(+ .hint),
    .editor-row:has(+ .form-grid) {
      border-bottom: 0;
      padding-bottom: 0;
    }
    .editor-fields {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 14px 12px;
      align-items: center;
    }
    .editor-actions {
      display: flex;
      gap: 0;
    }
    .editor-fields--criterion {
      grid-template-columns: minmax(0, 1fr) 96px;
    }
    .editor-fields ion-badge {
      justify-self: start;
    }
    .program {
      margin: 0 0 12px;
    }
    .program:has(+ .hint) {
      margin: 0;
    }
    .na {
      margin: 14px 0 4px;
    }
    @media (max-width: 640px) {
      .editor-row--many {
        grid-template-columns: minmax(0, 1fr);
      }
      .editor-row--many .editor-actions {
        justify-content: flex-end;
      }
    }
    .sum {
      font-variant-numeric: tabular-nums;
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Paramètres</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      @if (draft(); as d) {
        <div class="page page--narrow stack ds-settings" (ionInput)="touch()" (ionChange)="touch()">
          <p class="ds-lead">{{ session.edition()?.name }}</p>
          <div class="ds-seg ds-seg--scroll" role="tablist" aria-label="Sections des paramètres">
            @for (t of sections; track t.id) {
              <button type="button" role="tab" [attr.aria-selected]="section() === t.id" (click)="section.set(t.id)">
                {{ t.label }}
              </button>
            }
          </div>
          @if (changedElsewhere()) {
            <div class="callout callout--warning row row--between">
              <span>Les paramètres ont été modifiés par quelqu’un d’autre pendant votre saisie.</span>
              <ion-button size="small" fill="outline" (click)="reset()"
                >Recharger (vos modifications seront perdues)</ion-button
              >
            </div>
          }
          @switch (section()) {
            @case ('general') {
              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Édition</div>
                <div class="form-grid">
                  <ion-item
                    ><ion-input label="Nom" labelPlacement="stacked" [(ngModel)]="d.name" [maxlength]="120"
                  /></ion-item>
                  <ion-item
                    ><ion-input label="Année" labelPlacement="stacked" type="number" min="0" [(ngModel)]="d.year"
                  /></ion-item>
                  <ion-item>
                    <ion-select label="Phase" labelPlacement="stacked" interface="popover" [(ngModel)]="d.phase">
                      @for (p of phases; track p) {
                        <ion-select-option [value]="p">{{ phaseLabels[p] }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                </div>
                <p class="hint">
                  La phase pilote ce que chacun peut faire : inscriptions et équipes en « Inscriptions ouvertes »,
                  rendez-vous et évaluations ensuite. Le changement est immédiat pour tous.
                </p>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="panel__head">
                  <div class="section-title">Formations</div>
                  <ion-button size="small" fill="clear" (click)="addProgram(d)"
                    ><ion-icon slot="start" name="add-outline" />Ajouter</ion-button
                  >
                </div>
                @for (p of d.programs; track $index) {
                  <div class="editor-row">
                    <div class="editor-fields">
                      <ion-input
                        fill="outline"
                        label="Code"
                        labelPlacement="stacked"
                        [(ngModel)]="p.id"
                        [readonly]="savedProgramIds().has(p.id)"
                        [maxlength]="20"
                      />
                      <ion-input fill="outline" label="Libellé" labelPlacement="stacked" [(ngModel)]="p.label" />
                    </div>
                    <div class="editor-actions">
                      <ion-button
                        fill="clear"
                        color="danger"
                        (click)="removeProgram(d, $index)"
                        title="Retirer"
                        aria-label="Retirer"
                        ><ion-icon slot="icon-only" name="trash-outline"
                      /></ion-button>
                    </div>
                  </div>
                }
                <p class="hint">
                  Le code d’une formation enregistrée ne change plus (il est utilisé par les personnes et les règles
                  d’équipe).
                </p>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Accès</div>
                <div class="form-grid">
                  <ion-item>
                    <ion-input
                      label="Domaines e-mail autorisés"
                      labelPlacement="stacked"
                      placeholder="sesame.com.tn"
                      [value]="d.allowedEmailDomains.join(', ')"
                      (ionInput)="setDomains(d, $event.detail.value)"
                    />
                  </ion-item>
                </div>
                <p class="hint">
                  Séparés par des virgules. Vide = tout domaine accepté à l’import. Seules les personnes de la liste de
                  l’édition peuvent se connecter.
                </p>
              </div>
            }

            @case ('calendar') {
              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Dates clés</div>
                <div class="form-grid">
                  @for (f of dateFields; track f.key) {
                    <ion-item>
                      <ion-input
                        [label]="f.label"
                        labelPlacement="stacked"
                        type="datetime-local"
                        [value]="localDate(d.dates[f.key])"
                        (ionInput)="setDate(d, f.key, $event.detail.value)"
                        [clearInput]="true"
                        [helperText]="f.hint || undefined"
                      />
                    </ion-item>
                  }
                </div>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Rendez-vous avec les experts</div>
                <div class="form-grid">
                  <ion-item class="field-toggle span"
                    ><ion-toggle [(ngModel)]="d.booking.enabled"
                      >Réservations ouvertes aux équipes</ion-toggle
                    ></ion-item
                  >
                  <ion-item
                    ><ion-input
                      label="Durée d’un créneau (minutes)"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      [(ngModel)]="d.booking.slotMinutes"
                  /></ion-item>
                  <ion-item>
                    <ion-input
                      label="Rendez-vous à venir max. par équipe"
                      helperText="Vide = illimité"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      [(ngModel)]="d.booking.maxActivePerTeam"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Délai de réservation (minutes)"
                      helperText="Temps minimum avant le début du créneau"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      [(ngModel)]="d.booking.minLeadMinutes"
                    />
                  </ion-item>
                  <ion-item>
                    <ion-input
                      label="Marge entre activités (minutes)"
                      helperText="Entre le rendez-vous et les autres activités de l’équipe"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      [(ngModel)]="d.booking.bufferMinutes"
                    />
                  </ion-item>
                </div>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Rappels sur le téléphone</div>
                <div class="form-grid">
                  <ion-item>
                    <ion-input
                      label="Délais avant chaque activité (minutes)"
                      labelPlacement="stacked"
                      [value]="d.reminderOffsetsMinutes.join(', ')"
                      (ionInput)="setOffsets(d, $event.detail.value)"
                    />
                  </ion-item>
                </div>
                <p class="hint">
                  Séparés par des virgules. Actuellement : {{ offsetsText(d) }} avant. Exemple : 1440, 60 = la veille et
                  une heure avant.
                </p>
              </div>
            }

            @case ('teams') {
              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Taille des équipes mixtes</div>
                <div class="editor-fields">
                  <ion-input
                    fill="outline"
                    label="Minimum"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [(ngModel)]="d.teamRules.minSize"
                  />
                  <ion-input
                    fill="outline"
                    label="Maximum"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [(ngModel)]="d.teamRules.maxSize"
                  />
                </div>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Composition par formation</div>
                @for (p of d.programs; track p.id) {
                  @let rule = d.teamRules.composition[p.id];
                  <div class="editor-row">
                    <div>
                      <p class="program">
                        <strong>{{ p.id }}</strong>
                        @if (p.label !== p.id) {
                          <span class="soft"> · {{ p.label }}</span>
                        }
                      </p>
                      @if (d.teamRules.isolatedPrograms.includes(p.id)) {
                        <p class="hint">
                          Équipes séparées ({{ d.teamRules.isolatedTeamSize.min }} à
                          {{ d.teamRules.isolatedTeamSize.max }} personnes).
                        </p>
                      } @else if (rule) {
                        <div class="editor-fields">
                          <ion-input
                            fill="outline"
                            label="Min. par équipe"
                            labelPlacement="stacked"
                            type="number"
                            min="0"
                            [(ngModel)]="d.teamRules.composition[p.id].min"
                          />
                          <ion-input
                            fill="outline"
                            label="Max. par équipe"
                            labelPlacement="stacked"
                            type="number"
                            min="0"
                            [(ngModel)]="d.teamRules.composition[p.id].max"
                          />
                        </div>
                      } @else {
                        <p class="hint">Non admise dans les équipes mixtes.</p>
                      }
                    </div>
                    <div class="editor-actions">
                      <ion-select
                        class="pill"
                        interface="popover"
                        [value]="programMode(d, p.id)"
                        (ionChange)="setProgramMode(d, p.id, $event.detail.value)"
                        aria-label="Place de la formation"
                      >
                        <ion-select-option value="mixed">Équipes mixtes</ion-select-option>
                        <ion-select-option value="isolated">Équipes séparées</ion-select-option>
                        <ion-select-option value="none">Non admise</ion-select-option>
                      </ion-select>
                    </div>
                  </div>
                }
                <p class="hint sum">
                  Somme des minimums : {{ compositionSums(d).min }} · somme des maximums : {{ compositionSums(d).max }}
                </p>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Équipes séparées</div>
                <div class="editor-fields">
                  <ion-input
                    fill="outline"
                    label="Taille minimum"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [(ngModel)]="d.teamRules.isolatedTeamSize.min"
                  />
                  <ion-input
                    fill="outline"
                    label="Taille maximum"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [(ngModel)]="d.teamRules.isolatedTeamSize.max"
                  />
                </div>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Application des règles</div>
                <div class="form-grid">
                  <ion-item>
                    <ion-select
                      label="Quand une adhésion dépasse un maximum"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="d.teamRules.enforcement"
                    >
                      <ion-select-option value="flag">Accepter et signaler (Pilotage)</ion-select-option>
                      <ion-select-option value="block">Refuser l’adhésion</ion-select-option>
                    </ion-select>
                  </ion-item>
                </div>
                <p class="hint">Les minimums ne bloquent jamais : une équipe incomplète peut toujours recruter.</p>
              </div>
            }

            @case ('grading') {
              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Pondérations</div>
                <div class="editor-fields">
                  <ion-input
                    fill="outline"
                    label="Semaine (%)"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [value]="pct(d.grading.weights.week)"
                    (ionInput)="setWeight(d, 'week', $event.detail.value)"
                  />
                  <ion-input
                    fill="outline"
                    label="Mini-jury (%)"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [value]="pct(d.grading.weights.jury)"
                    [readonly]="true"
                  />
                  <ion-input
                    fill="outline"
                    label="Individuel (%)"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [value]="pct(d.grading.weights.individual)"
                    (ionInput)="setWeight(d, 'individual', $event.detail.value)"
                  />
                  <ion-input
                    fill="outline"
                    label="Groupe (%)"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [value]="pct(d.grading.weights.group)"
                    [readonly]="true"
                  />
                </div>
                <p class="hint">
                  Note d’étape = individuel × {{ pct(d.grading.weights.individual) }} % + groupe ×
                  {{ pct(d.grading.weights.group) }} %. Note finale = semaine × {{ pct(d.grading.weights.week) }} % +
                  mini-jury × {{ pct(d.grading.weights.jury) }} % + bonus de prix.
                </p>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="panel__head">
                  <div class="section-title">Critères de groupe</div>
                  <ion-button size="small" fill="clear" (click)="addCriterion(d.grading.groupCriteria)"
                    ><ion-icon slot="start" name="add-outline" />Ajouter</ion-button
                  >
                </div>
                <ng-container *ngTemplateOutlet="criteriaEditor; context: { $implicit: d.grading.groupCriteria }" />
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="panel__head">
                  <div class="section-title">Critères individuels</div>
                  <ion-button size="small" fill="clear" (click)="addCriterion(d.grading.individualCriteria)"
                    ><ion-icon slot="start" name="add-outline" />Ajouter</ion-button
                  >
                </div>
                <ng-container
                  *ngTemplateOutlet="criteriaEditor; context: { $implicit: d.grading.individualCriteria }"
                />
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Barème et règles</div>
                <div class="form-grid">
                  <ion-item
                    ><ion-input
                      label="Note maximale"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      [(ngModel)]="d.grading.maxGrade"
                  /></ion-item>
                  <ion-item
                    ><ion-input
                      label="Décimales des notes calculées"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      max="4"
                      [(ngModel)]="d.grading.decimals"
                  /></ion-item>
                  <ion-item>
                    <ion-select
                      label="Étudiant absent à une évaluation validée"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="d.grading.absentPolicy"
                    >
                      @for (p of absentPolicies; track p) {
                        <ion-select-option [value]="p">{{ absentLabels[p] }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                  <ion-item>
                    <ion-select
                      label="Aucune évaluation de semaine validée"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="d.grading.missingWeekPolicy"
                    >
                      @for (p of missingWeekPolicies; track p) {
                        <ion-select-option [value]="p">{{ missingWeekLabels[p] }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                </div>
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="panel__head">
                  <div class="section-title">Prix et bonus</div>
                  <ion-button size="small" fill="clear" (click)="addPrize(d)"
                    ><ion-icon slot="start" name="add-outline" />Ajouter</ion-button
                  >
                </div>
                @for (p of d.grading.prizes; track $index) {
                  <div class="editor-row">
                    <div class="editor-fields">
                      <ion-input
                        fill="outline"
                        label="Rang"
                        labelPlacement="stacked"
                        type="number"
                        min="0"
                        [(ngModel)]="p.rank"
                      />
                      <ion-input fill="outline" label="Libellé" labelPlacement="stacked" [(ngModel)]="p.label" />
                      <ion-input
                        fill="outline"
                        label="Bonus (points)"
                        labelPlacement="stacked"
                        type="number"
                        min="0"
                        [(ngModel)]="p.bonus"
                      />
                    </div>
                    <div class="editor-actions">
                      <ion-button
                        fill="clear"
                        color="danger"
                        (click)="removeAt(d.grading.prizes, $index)"
                        title="Retirer"
                        aria-label="Retirer"
                        ><ion-icon slot="icon-only" name="trash-outline"
                      /></ion-button>
                    </div>
                  </div>
                }
                <div class="form-grid">
                  <ion-item
                    ><ion-input
                      label="Nombre d’équipes finalistes"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      [(ngModel)]="d.finalistsCount"
                  /></ion-item>
                </div>
              </div>
            }

            @case ('tracking') {
              <div class="panel ds-card ds-card--pad">
                <div class="panel__head">
                  <div class="section-title">Statuts de dépôt Moodle</div>
                  <ion-button size="small" fill="clear" (click)="addStatus(d)"
                    ><ion-icon slot="start" name="add-outline" />Ajouter</ion-button
                  >
                </div>
                @for (s of d.depositStatuses; track $index; let first = $first, last = $last) {
                  <div class="editor-row editor-row--many">
                    <div class="editor-fields">
                      <ion-input
                        fill="outline"
                        label="Libellé"
                        labelPlacement="stacked"
                        [(ngModel)]="s.label"
                        (ionChange)="statusLabelChanged(d, s)"
                      />
                      <ion-select
                        fill="outline"
                        label="Couleur"
                        labelPlacement="stacked"
                        interface="popover"
                        [(ngModel)]="s.color"
                      >
                        @for (c of colors; track c.value) {
                          <ion-select-option [value]="c.value">{{ c.label }}</ion-select-option>
                        }
                      </ion-select>
                      <ion-badge [color]="s.color">{{ s.label || '—' }}</ion-badge>
                    </div>
                    <div class="editor-actions">
                      <ion-button
                        fill="clear"
                        (click)="move(d.depositStatuses, $index, -1)"
                        [disabled]="first"
                        title="Monter"
                        aria-label="Monter"
                        ><ion-icon slot="icon-only" name="arrow-up-outline"
                      /></ion-button>
                      <ion-button
                        fill="clear"
                        (click)="move(d.depositStatuses, $index, 1)"
                        [disabled]="last"
                        title="Descendre"
                        aria-label="Descendre"
                        ><ion-icon slot="icon-only" name="arrow-down-outline"
                      /></ion-button>
                      <ion-button
                        fill="clear"
                        color="danger"
                        (click)="removeAt(d.depositStatuses, $index)"
                        title="Retirer"
                        aria-label="Retirer"
                        ><ion-icon slot="icon-only" name="trash-outline"
                      /></ion-button>
                    </div>
                  </div>
                }
              </div>

              <div class="panel ds-card ds-card--pad">
                <div class="section-title">Assiduité</div>
                <div class="form-grid">
                  <ion-item>
                    <ion-input
                      label="Seuil d’alerte (% de présence)"
                      labelPlacement="stacked"
                      type="number"
                      min="0"
                      [value]="pct(d.attendanceAlertThreshold)"
                      (ionInput)="setThreshold(d, $event.detail.value)"
                    />
                  </ion-item>
                </div>
                <p class="hint">Les étudiants sous ce taux sont signalés dans « À traiter », sur le Pilotage.</p>
              </div>
            }
          }

          @if (issues().length > 0) {
            <div class="callout callout--danger">
              <strong>À corriger avant d’enregistrer :</strong>
              <ul>
                @for (i of issues(); track i.path + i.message) {
                  <li>{{ i.message }}</li>
                }
              </ul>
            </div>
          }
          @if (dirty()) {
            @for (i of impacts(); track i.message) {
              <div class="callout" [class]="'callout callout--' + (i.level === 'info' ? 'info' : i.level)">
                {{ i.message }}
              </div>
            }
          }
        </div>

        <ng-template #criteriaEditor let-list>
          @for (c of list; track $index; let first = $first, last = $last) {
            <div class="editor-row editor-row--many">
              <div>
                <div class="editor-fields editor-fields--criterion">
                  <ion-input
                    fill="outline"
                    label="Libellé"
                    labelPlacement="stacked"
                    [(ngModel)]="c.label"
                    (ionChange)="criterionLabelChanged(list, c)"
                  />
                  <ion-input
                    fill="outline"
                    label="Poids"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [(ngModel)]="c.weight"
                  />
                </div>
                <ion-input
                  fill="outline"
                  label="Aide pour l’évaluateur"
                  labelPlacement="stacked"
                  [(ngModel)]="c.description"
                  class="ion-margin-top"
                />
                <ion-toggle class="na" labelPlacement="end" [(ngModel)]="c.optional"
                  >Peut être « non applicable »</ion-toggle
                >
                <p class="hint">Identifiant : {{ c.id }} · {{ weightShare(list, c) | pct }} de la note</p>
              </div>
              <div class="editor-actions">
                <ion-button
                  fill="clear"
                  (click)="move(list, $index, -1)"
                  [disabled]="first"
                  title="Monter"
                  aria-label="Monter"
                  ><ion-icon slot="icon-only" name="arrow-up-outline"
                /></ion-button>
                <ion-button
                  fill="clear"
                  (click)="move(list, $index, 1)"
                  [disabled]="last"
                  title="Descendre"
                  aria-label="Descendre"
                  ><ion-icon slot="icon-only" name="arrow-down-outline"
                /></ion-button>
                <ion-button
                  fill="clear"
                  color="danger"
                  (click)="removeAt(list, $index)"
                  title="Retirer"
                  aria-label="Retirer"
                  ><ion-icon slot="icon-only" name="trash-outline"
                /></ion-button>
              </div>
            </div>
          }
        </ng-template>
      } @else {
        <ion-progress-bar type="indeterminate" />
      }
    </ion-content>

    @if (draft()) {
      <ion-footer class="ds-footbar">
        <div class="ds-savebar">
          <span class="ds-savebar__text">
            @if (dirty()) {
              {{ changedLabels().length | counted: 'modification' }} · {{ changedLabels().join(', ') }}
            } @else {
              Aucune modification
            }
          </span>
          @if (dirty()) {
            <ion-button fill="outline" (click)="reset()">Annuler</ion-button>
          }
          <ion-button (click)="save()" [disabled]="!dirty() || issues().length > 0 || session.readOnly()"
            >Enregistrer</ion-button
          >
        </div>
      </ion-footer>
    }
  `,
})
export class SettingsPage implements HasUnsavedChanges {
  /** Guarded by unsavedChangesGuard (navigation) and onUnload (reload / closing the tab). */
  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  protected onUnload(event: BeforeUnloadEvent): void {
    warnOnUnload(this, event);
  }

  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly editions = inject(EditionsRepository);
  private readonly ui = inject(UiService);

  protected readonly phases = EDITION_PHASES;
  protected readonly phaseLabels = PHASE_LABELS;
  protected readonly dateFields = DATE_FIELDS;
  protected readonly colors = COLORS;
  protected readonly absentPolicies = Object.keys(ABSENT_POLICY_LABELS) as AbsentPolicy[];
  protected readonly absentLabels = ABSENT_POLICY_LABELS;
  protected readonly missingWeekPolicies = Object.keys(MISSING_WEEK_POLICY_LABELS) as MissingWeekPolicy[];
  protected readonly missingWeekLabels = MISSING_WEEK_POLICY_LABELS;

  private readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);
  private readonly evaluations = live(this.data.evaluations$);
  private readonly results = live(this.data.results$);

  protected readonly section = signal<Section>('general');
  protected readonly draft = signal<Draft | null>(null);
  private readonly formVersion = signal(0);
  /** Edition the draft was taken from: a change made elsewhere is merged only when the form is clean. */
  private readonly base = signal<Edition | null>(null);

  constructor() {
    effect(() => {
      const e = this.session.edition();
      untracked(() => {
        if (!e) return this.draft.set(null);
        if (!this.draft() || !this.dirty() || this.base()?.id !== e.id) this.load(e);
      });
    });
  }

  private load(e: Edition): void {
    this.base.set(e);
    this.draft.set(stripEdition(e));
    this.touch();
  }

  protected touch(): void {
    this.formVersion.update((v) => v + 1);
  }

  private readonly normalized = computed(() => {
    this.formVersion();
    const d = this.draft();
    return d ? normalize(d) : null;
  });

  protected readonly dirty = computed(() => {
    const n = this.normalized();
    const b = this.base();
    return !!n && !!b && canonicalJson(n) !== canonicalJson(normalize(stripEdition(b)));
  });

  /** Areas changed in the draft, named in the save bar (« 1 modification · Phase »). */
  protected readonly changedLabels = computed(() => {
    const n = this.normalized() as Record<string, unknown> | null;
    const b = this.base();
    if (!n || !b) return [];
    const before = normalize(stripEdition(b)) as Record<string, unknown>;
    return Object.keys(n)
      .filter((k) => canonicalJson(n[k]) !== canonicalJson(before[k]))
      .map((k) => SETTING_LABELS[k] ?? k);
  });

  protected readonly sections: readonly { id: Section; label: string }[] = [
    { id: 'general', label: 'Général' },
    { id: 'calendar', label: 'Calendrier' },
    { id: 'teams', label: 'Équipes' },
    { id: 'grading', label: 'Notation' },
    { id: 'tracking', label: 'Suivi' },
  ];

  protected readonly issues = computed(() => {
    const n = this.normalized();
    return n ? validateEditionSettings(n) : [];
  });

  protected readonly impacts = computed(() => {
    const n = this.normalized();
    const b = this.base();
    if (!n || !b) return [];
    return settingsImpact(stripEdition(b), n, {
      roster: this.roster() ?? [],
      teams: this.teams() ?? [],
      evaluations: this.evaluations() ?? [],
      results: this.results() ?? [],
    });
  });

  protected readonly changedElsewhere = computed(() => {
    const b = this.base();
    const e = this.session.edition();
    return !!b && !!e && b.id === e.id && canonicalJson(stripEdition(b)) !== canonicalJson(stripEdition(e));
  });

  protected readonly savedProgramIds = computed(() => new Set((this.base()?.programs ?? []).map((p) => p.id)));
  private readonly savedCriterionIds = computed(() => {
    const g = this.base()?.grading;
    return new Set([...(g?.groupCriteria ?? []), ...(g?.individualCriteria ?? [])].map((c) => c.id));
  });
  private readonly savedStatusIds = computed(() => new Set((this.base()?.depositStatuses ?? []).map((s) => s.id)));

  // ── Field helpers ──────────────────────────────────────────────────────

  protected localDate(d: Date | null): string {
    return toLocalInput(d);
  }

  protected setDate(d: Draft, key: keyof EditionDates, value: string | null | undefined): void {
    d.dates[key] = fromLocalInput(value);
    this.touch();
  }

  protected setDomains(d: Draft, value: string | null | undefined): void {
    d.allowedEmailDomains = (value ?? '').split(/[,;\s]+/).filter(Boolean);
    this.touch();
  }

  protected setOffsets(d: Draft, value: string | null | undefined): void {
    d.reminderOffsetsMinutes = (value ?? '')
      .split(/[,;\s]+/)
      .filter(Boolean)
      .map((x) => Number(x));
    this.touch();
  }

  protected offsetsText(d: Draft): string {
    const valid = d.reminderOffsetsMinutes.filter((m) => Number.isInteger(m) && m > 0);
    return valid.length ? valid.map(minutesText).join(', ') : 'aucun rappel';
  }

  protected pct(v: number): number {
    return Math.round(num(v) * 1000) / 10;
  }

  protected setWeight(d: Draft, key: 'week' | 'individual', value: string | null | undefined): void {
    const v = Math.min(1, Math.max(0, num(value) / 100));
    const w = d.grading.weights;
    if (key === 'week') {
      w.week = round4(v);
      w.jury = round4(1 - v);
    } else {
      w.individual = round4(v);
      w.group = round4(1 - v);
    }
    this.touch();
  }

  protected setThreshold(d: Draft, value: string | null | undefined): void {
    d.attendanceAlertThreshold = round4(Math.min(1, Math.max(0, num(value) / 100)));
    this.touch();
  }

  // ── Programs and composition ───────────────────────────────────────────

  protected addProgram(d: Draft): void {
    d.programs = [...d.programs, { id: '', label: '' }];
    this.touch();
  }

  protected removeProgram(d: Draft, index: number): void {
    const id = d.programs[index]?.id;
    d.programs = d.programs.filter((_, i) => i !== index);
    if (id) {
      const { [id]: _removed, ...rest } = d.teamRules.composition;
      d.teamRules.composition = rest;
      d.teamRules.isolatedPrograms = d.teamRules.isolatedPrograms.filter((p) => p !== id);
    }
    this.touch();
  }

  protected programMode(d: Draft, id: string): 'mixed' | 'isolated' | 'none' {
    if (d.teamRules.isolatedPrograms.includes(id)) return 'isolated';
    return d.teamRules.composition[id] ? 'mixed' : 'none';
  }

  protected setProgramMode(d: Draft, id: string, mode: 'mixed' | 'isolated' | 'none'): void {
    if (this.programMode(d, id) === mode) return;
    const { [id]: previous, ...rest } = d.teamRules.composition;
    d.teamRules.composition = mode === 'mixed' ? { ...rest, [id]: previous ?? { min: 0, max: 1 } } : rest;
    d.teamRules.isolatedPrograms =
      mode === 'isolated'
        ? [...new Set([...d.teamRules.isolatedPrograms, id])]
        : d.teamRules.isolatedPrograms.filter((p) => p !== id);
    this.touch();
  }

  protected compositionSums(d: Draft): { min: number; max: number } {
    let min = 0;
    let max = 0;
    for (const r of Object.values(d.teamRules.composition)) {
      min += num(r.min);
      max += num(r.max);
    }
    return { min, max };
  }

  // ── Lists (criteria, prizes, statuses) ─────────────────────────────────

  protected move<T>(list: T[], index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    this.touch();
  }

  protected removeAt<T>(list: T[], index: number): void {
    list.splice(index, 1);
    this.touch();
  }

  private allCriterionIds(): string[] {
    const g = this.draft()?.grading;
    return [...(g?.groupCriteria ?? []), ...(g?.individualCriteria ?? [])].map((c) => c.id);
  }

  protected addCriterion(list: Criterion[]): void {
    list.push({ id: slugId('critere', this.allCriterionIds(), 'critere'), label: '', weight: 1, optional: false });
    this.touch();
  }

  /** A new criterion takes its id from its label; a saved one keeps its id (scores refer to it). */
  protected criterionLabelChanged(_list: Criterion[], c: Criterion): void {
    if (this.savedCriterionIds().has(c.id) || !c.label.trim()) return;
    c.id = slugId(
      c.label,
      this.allCriterionIds().filter((id) => id !== c.id),
      'critere',
    );
    this.touch();
  }

  protected weightShare(list: Criterion[], c: Criterion): number | null {
    const total = list.reduce((s, x) => s + num(x.weight), 0);
    return total > 0 ? num(c.weight) / total : null;
  }

  protected addPrize(d: Draft): void {
    const rank = d.grading.prizes.reduce((m, p) => Math.max(m, num(p.rank)), 0) + 1;
    d.grading.prizes = [...d.grading.prizes, { rank, label: `${rank}e prix`, bonus: 0 }];
    this.touch();
  }

  protected addStatus(d: Draft): void {
    d.depositStatuses = [
      ...d.depositStatuses,
      {
        id: slugId(
          'statut',
          d.depositStatuses.map((s) => s.id),
          'statut',
        ),
        label: '',
        color: 'medium',
      },
    ];
    this.touch();
  }

  protected statusLabelChanged(d: Draft, s: Draft['depositStatuses'][number]): void {
    if (this.savedStatusIds().has(s.id) || !s.label.trim()) return;
    s.id = slugId(
      s.label,
      d.depositStatuses.filter((x) => x !== s).map((x) => x.id),
      'statut',
    );
  }

  // ── Save ───────────────────────────────────────────────────────────────

  protected reset(): void {
    const e = this.session.edition();
    if (e) this.load(e);
  }

  protected async save(): Promise<void> {
    const n = this.normalized();
    const base = this.base();
    if (!n || !base || this.issues().length > 0) return;
    const dangers = this.impacts().filter((i) => i.level === 'danger');
    if (dangers.length > 0) {
      const ok = await this.ui.confirm({
        header: 'Confirmer ces changements ?',
        message: dangers.map((i) => i.message).join(' '),
        confirmText: 'Enregistrer quand même',
        destructive: true,
      });
      if (!ok) return;
    }
    const reason = await this.ui.prompt({
      header: 'Enregistrer les paramètres',
      message: 'Motif (facultatif), conservé dans le journal.',
      multiline: true,
    });
    if (reason === null) return;
    const done = await this.ui.busy(() => this.editions.update(base, n, reason.trim() || undefined).then(() => true), {
      success: 'Paramètres enregistrés.',
    });
    // The session's edition listener brings the saved values back; reload from them.
    if (done) {
      this.base.set({ ...base, ...n });
      this.draft.set(structuredClone(n));
      this.touch();
    }
  }
}

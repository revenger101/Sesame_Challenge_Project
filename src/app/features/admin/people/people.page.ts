import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { RosterRepository, type PersonInput } from '../../../core/data/roster.repository';
import { TeamsRepository } from '../../../core/data/teams.repository';
import { ExportService, stamp } from '../../../core/export/export.service';
import { compositionIssueLabel, ROLE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { canJoin } from '../../../domain/composition';
import { EDITION_ROLES, fullName, normalizeEmail, type Role, type RosterEntry } from '../../../domain/models';
import { isValidEmail, normalizeKey } from '../../../domain/roster-import';
import { DS } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';
import { wideScreen } from '../../../shared/viewport';

type Quick = 'all' | 'students' | 'notActivated' | 'noTeam' | 'disabled';

interface PersonForm extends PersonInput {
  teamId: string | null;
}

const emptyForm = (): PersonForm => ({
  email: '',
  firstName: '',
  lastName: '',
  program: null,
  roles: ['student'],
  active: true,
  teamId: null,
});

@Component({
  selector: 'app-people',
  imports: [...DS, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Personnes</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="openMenu()" aria-label="Plus d’actions sur les personnes"
            ><ion-icon slot="icon-only" name="ellipsis-horizontal"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page">
        <p class="ds-lead" [class.is-loading]="roster() === undefined">
          {{ (roster() ?? []).length | counted: 'personne' }} dans l’édition
        </p>
        <ion-searchbar
          class="ds-search"
          placeholder="Nom, e-mail, équipe"
          aria-label="Chercher une personne par nom, e-mail ou équipe"
          [debounce]="200"
          [value]="search()"
          (ionInput)="search.set($event.detail.value ?? '')"
        />
        <div class="ds-chips" role="group" aria-label="Filtrer les personnes">
          @for (c of quickChips(); track c.value) {
            <button
              type="button"
              class="ds-chip"
              [attr.aria-pressed]="quick() === c.value"
              (click)="quick.set(c.value)"
            >
              {{ c.label }} <span class="ds-chip__count">{{ c.count }}</span>
            </button>
          }
          <button
            type="button"
            class="ds-chip"
            [attr.aria-pressed]="advancedCount() > 0"
            aria-haspopup="dialog"
            (click)="filtersOpen.set(true)"
          >
            <ion-icon name="options-outline" aria-hidden="true" />Filtres
            @if (advancedCount()) {
              <span class="ds-chip__count">{{ advancedCount() }}</span>
            }
          </button>
        </div>
        @if (filtered().length !== (roster() ?? []).length) {
          <p class="ds-small ds-muted" role="status">{{ filtered().length | counted: 'personne' }} affichée(s)</p>
        }

        @if (roster() === undefined) {
          <ion-skeleton-text animated style="height: 240px; border-radius: 18px" />
        } @else if (filtered().length === 0) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="people-outline" aria-hidden="true" /></div>
            <h3>{{ (roster() ?? []).length ? 'Personne ne correspond' : 'Aucune personne' }}</h3>
            <p>
              {{
                (roster() ?? []).length
                  ? 'Changez la recherche ou les filtres.'
                  : 'Importez la liste des étudiants depuis Excel.'
              }}
            </p>
            @if (!(roster() ?? []).length && !session.readOnly()) {
              <ion-button routerLink="/app/admin/people/import">Importer</ion-button>
            }
          </div>
        } @else if (!wide()) {
          <ul class="ds-list">
            @for (p of filtered(); track p.email) {
              <li>
                <button type="button" class="ds-row" (click)="view(p)">
                  <app-avatar [name]="p | fullName" />
                  <span class="ds-row__main">
                    <span class="ds-row__title">{{ p.lastName }} {{ p.firstName }}</span>
                    <span class="ds-row__sub">{{ subline(p) }}</span>
                  </span>
                  <span [class]="'ds-badge ' + accountClass(p)">{{ accountLabel(p) }}</span>
                </button>
              </li>
            }
          </ul>
        } @else {
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr>
                  <th>Personne</th>
                  <th>Formation</th>
                  <th>Rôles</th>
                  <th>Équipe</th>
                  <th>Compte</th>
                </tr>
              </thead>
              <tbody>
                @for (p of filtered(); track p.email) {
                  <tr class="clickable" tabindex="0" (click)="view(p)" (keydown.enter)="view(p)">
                    <td>
                      <div class="who">
                        <app-avatar [name]="p | fullName" />
                        <div class="who__text">
                          <span class="who__name">{{ p.lastName }} {{ p.firstName }}</span>
                          <div class="small muted break">{{ p.email }}</div>
                        </div>
                      </div>
                    </td>
                    <td [class.td-empty]="!p.program">{{ p.program || '—' }}</td>
                    <td>{{ rolesText(p.roles) }}</td>
                    <td [class.td-empty]="!p.teamId">{{ teamName(p.teamId) }}</td>
                    <td>
                      <span [class]="'ds-badge ' + accountClass(p)">{{ accountLabel(p) }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div class="ds-fab-space"></div>
      </div>

      @if (!session.readOnly()) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <button type="button" class="ds-fab" (click)="openNew()">
            <ion-icon name="person-add-outline" aria-hidden="true" />Ajouter
          </button>
        </ion-fab>
      }

      <!-- Filters by role and programme -->
      <ion-modal
        class="ds-sheet"
        [isOpen]="filtersOpen()"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="filtersOpen.set(false)"
      >
        <ng-template>
          <div class="ds-sheet__body">
            <h2>Filtres</h2>
            <span class="ds-label">Rôle</span>
            <div class="ds-chips ds-chips--wrap" role="group" aria-label="Rôle">
              <button
                type="button"
                class="ds-chip"
                [attr.aria-pressed]="roleFilter() === ''"
                (click)="roleFilter.set('')"
              >
                Tous
              </button>
              @for (r of roles; track r) {
                <button
                  type="button"
                  class="ds-chip"
                  [attr.aria-pressed]="roleFilter() === r"
                  (click)="roleFilter.set(r)"
                >
                  {{ roleLabels[r] }}
                </button>
              }
            </div>
            <span class="ds-label">Formation</span>
            <div class="ds-chips ds-chips--wrap" role="group" aria-label="Formation">
              <button
                type="button"
                class="ds-chip"
                [attr.aria-pressed]="programFilter() === ''"
                (click)="programFilter.set('')"
              >
                Toutes
              </button>
              @for (p of programs(); track p.id) {
                <button
                  type="button"
                  class="ds-chip"
                  [attr.aria-pressed]="programFilter() === p.id"
                  (click)="programFilter.set(p.id)"
                >
                  {{ p.id }}
                </button>
              }
            </div>
            <ion-button class="ds-block" expand="block" (click)="filtersOpen.set(false)"
              >Voir {{ filtered().length | counted: 'personne' }}</ion-button
            >
            @if (advancedCount()) {
              <ion-button expand="block" fill="clear" (click)="clearAdvanced()">Effacer les filtres</ion-button>
            }
          </div>
        </ng-template>
      </ion-modal>

      <!-- Person: read first, the pencil edits -->
      <ion-modal
        class="ds-sheet"
        [isOpen]="!!viewing()"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="viewingEmail.set(null)"
      >
        <ng-template>
          @if (viewing(); as p) {
            <div class="ds-sheet__body">
              <div class="ds-split">
                <div class="ds-invite__who">
                  <app-avatar class="initials--lg" [name]="p | fullName" />
                  <div class="ds-row__main">
                    <h2 class="ds-team__name">{{ p | fullName }}</h2>
                    <span class="ds-row__sub break">{{ p.email }}</span>
                  </div>
                </div>
                @if (!session.readOnly()) {
                  <button type="button" class="ds-icon-btn" (click)="openEdit(p)" aria-label="Modifier la personne">
                    <ion-icon name="create-outline" aria-hidden="true" />
                  </button>
                }
              </div>
              <div class="ds-list ds-block">
                <dl class="ds-field ds-field--row">
                  <dt>Rôles</dt>
                  <dd>{{ rolesText(p.roles) }}</dd>
                </dl>
                <dl class="ds-field ds-field--row">
                  <dt>Formation</dt>
                  <dd>{{ p.program || '—' }}</dd>
                </dl>
                @if (p.roles.includes('student')) {
                  <dl class="ds-field ds-field--row">
                    <dt>Équipe</dt>
                    <dd>
                      @if (p.teamId && teamById().get(p.teamId); as t) {
                        <a [routerLink]="['/app/admin/teams', t.id]" (click)="viewingEmail.set(null)">{{ t.name }}</a>
                      } @else {
                        <span class="ds-warn-text">Sans équipe</span>
                      }
                    </dd>
                  </dl>
                }
                <dl class="ds-field ds-field--row">
                  <dt>Compte</dt>
                  <dd>{{ p.uid ? 'Activé le ' + (p.linkedAt | frDate: 'short') : 'Pas encore créé' }}</dd>
                </dl>
                <ion-toggle
                  class="ds-row"
                  [checked]="p.active"
                  [disabled]="session.readOnly()"
                  (ionChange)="setActive(p, $event.detail.checked)"
                  >Accès autorisé</ion-toggle
                >
              </div>
              <p class="ds-note">
                <ion-icon name="information-circle-outline" aria-hidden="true" />
                {{ accountSentence(p) }}
              </p>
              @if (!session.readOnly()) {
                <ion-button expand="block" fill="clear" color="danger" (click)="remove(p)"
                  ><ion-icon slot="start" name="trash-outline" />Retirer de l’édition</ion-button
                >
              }
            </div>
          }
        </ng-template>
      </ion-modal>

      <!-- Person editor -->
      <ion-modal aria-label="Fiche de la personne" [isOpen]="!!form()" (didDismiss)="close()" class="modal-wide">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start"><ion-button (click)="close()">Annuler</ion-button></ion-buttons>
              <ion-title>{{ editing() ? 'Modifier' : 'Ajouter une personne' }}</ion-title>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (form(); as f) {
              <!-- ionInput/ionChange bubble here after ngModel has updated the form: re-run validation. -->
              <div class="stack" (ionInput)="touch()" (ionChange)="touch()">
                <ion-input
                  fill="outline"
                  label="Adresse e-mail"
                  labelPlacement="stacked"
                  type="email"
                  [readonly]="!!editing()"
                  [(ngModel)]="f.email"
                />
                <div class="ds-two">
                  <ion-input fill="outline" label="Prénom" labelPlacement="stacked" [(ngModel)]="f.firstName" />
                  <ion-input fill="outline" label="Nom" labelPlacement="stacked" [(ngModel)]="f.lastName" />
                </div>
                <span class="ds-label">Rôles</span>
                <div class="ds-chips ds-chips--wrap" role="group" aria-label="Rôles">
                  @for (r of roles; track r) {
                    <button
                      type="button"
                      class="ds-chip"
                      [attr.aria-pressed]="f.roles.includes(r)"
                      (click)="toggleRole(f, r, !f.roles.includes(r))"
                    >
                      {{ roleLabels[r] }}
                    </button>
                  }
                </div>
                <ion-select
                  fill="outline"
                  label="Formation"
                  labelPlacement="stacked"
                  [(ngModel)]="f.program"
                  interface="popover"
                >
                  <ion-select-option [value]="null">—</ion-select-option>
                  @for (p of programs(); track p.id) {
                    <ion-select-option [value]="p.id">{{ p.id }} — {{ p.label }}</ion-select-option>
                  }
                </ion-select>
                @if (f.roles.includes('student')) {
                  <ion-select
                    fill="outline"
                    label="Équipe"
                    labelPlacement="stacked"
                    [(ngModel)]="f.teamId"
                    interface="popover"
                  >
                    <ion-select-option [value]="null">Sans équipe</ion-select-option>
                    @for (t of sortedTeams(); track t.id) {
                      <ion-select-option [value]="t.id">{{ t.name }} ({{ t.memberEmails.length }})</ion-select-option>
                    }
                  </ion-select>
                }
                <ion-toggle [(ngModel)]="f.active">Accès autorisé</ion-toggle>
              </div>

              @if (problems().length > 0) {
                <ul class="ds-issues">
                  @for (problem of problems(); track problem) {
                    <li>{{ problem }}</li>
                  }
                </ul>
              }
              @for (w of warnings(); track w) {
                <p class="ds-note ds-note--warn"><ion-icon name="warning-outline" aria-hidden="true" />{{ w }}</p>
              }
            }
          </ion-content>
          <ion-footer class="ds-footbar">
            <div class="ds-savebar">
              <span class="ds-savebar__text">{{
                problems().length ? problems().length + ' point(s) à corriger' : 'Prêt à enregistrer'
              }}</span>
              <ion-button (click)="save()" [disabled]="problems().length > 0 || session.readOnly()"
                >Enregistrer</ion-button
              >
            </div>
          </ion-footer>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
})
export class PeoplePage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly rosterRepo = inject(RosterRepository);
  private readonly teamsRepo = inject(TeamsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);

  protected readonly roles = EDITION_ROLES;
  protected readonly roleLabels = ROLE_LABELS;

  protected readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);

  protected readonly search = signal('');
  protected readonly roleFilter = signal<Role | ''>('');
  protected readonly programFilter = signal('');
  protected readonly quick = signal<Quick>('all');
  protected readonly filtersOpen = signal(false);
  protected readonly viewingEmail = signal<string | null>(null);
  protected readonly viewing = computed(
    () => (this.roster() ?? []).find((p) => p.email === this.viewingEmail()) ?? null,
  );
  protected readonly wide = wideScreen();
  private readonly router = inject(Router);

  protected readonly form = signal<PersonForm | null>(null);
  protected readonly editing = signal<RosterEntry | null>(null);
  /** Bumped on every form edit so that validation re-runs (ngModel mutates the form object in place). */
  private readonly formVersion = signal(0);

  protected readonly programs = computed(() => this.session.edition()?.programs ?? []);
  protected readonly teamById = computed(() => new Map((this.teams() ?? []).map((t) => [t.id, t])));
  protected readonly sortedTeams = computed(() =>
    [...(this.teams() ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
  );

  protected readonly filtered = computed(() => {
    const q = normalizeKey(this.search());
    const role = this.roleFilter();
    const program = this.programFilter();
    const quick = this.quick();
    return [...(this.roster() ?? [])]
      .filter(
        (p) =>
          !q ||
          normalizeKey(`${p.firstName}${p.lastName}${p.email}${this.teamName(p.teamId)}`).includes(q) ||
          normalizeKey(`${p.lastName}${p.firstName}`).includes(q),
      )
      .filter((p) => !role || p.roles.includes(role))
      .filter((p) => !program || p.program === program)
      .filter((p) => this.inQuick(p, quick))
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
  });

  private inQuick(p: RosterEntry, quick: Quick): boolean {
    switch (quick) {
      case 'students':
        return p.roles.includes('student');
      case 'noTeam':
        return p.active && p.roles.includes('student') && (!p.teamId || !this.teamById().has(p.teamId));
      case 'notActivated':
        return !p.uid;
      case 'disabled':
        return !p.active;
      default:
        return true;
    }
  }

  /** « Tous » and « Étudiants » always; the other chips when they have someone. */
  protected readonly quickChips = computed(() => {
    const people = this.roster() ?? [];
    const defs: { value: Quick; label: string }[] = [
      { value: 'all', label: 'Tous' },
      { value: 'students', label: 'Étudiants' },
      { value: 'notActivated', label: 'Non activés' },
      { value: 'noTeam', label: 'Sans équipe' },
      { value: 'disabled', label: 'Accès retiré' },
    ];
    return defs
      .map((d) => ({ ...d, count: people.filter((p) => this.inQuick(p, d.value)).length }))
      .filter((d) => d.value === 'all' || d.value === 'students' || d.count > 0 || d.value === this.quick());
  });

  protected readonly advancedCount = computed(() => Number(!!this.roleFilter()) + Number(!!this.programFilter()));

  protected clearAdvanced(): void {
    this.roleFilter.set('');
    this.programFilter.set('');
  }

  /** « LM3 · GreenLoop » for a student, the roles for the others. */
  protected subline(p: RosterEntry): string {
    if (p.roles.includes('student')) {
      const team = p.teamId ? this.teamById().get(p.teamId)?.name : null;
      const others = p.roles.filter((r) => r !== 'student').map((r) => ROLE_LABELS[r]);
      return [p.program || 'Formation ?', team || 'sans équipe', ...others].join(' · ');
    }
    return this.rolesText(p.roles);
  }

  protected accountLabel(p: RosterEntry): string {
    return !p.active ? 'Accès retiré' : p.uid ? 'Activé' : 'En attente';
  }

  protected accountClass(p: RosterEntry): string {
    return !p.active ? 'ds-badge--danger' : p.uid ? 'ds-badge--ok' : '';
  }

  protected accountSentence(p: RosterEntry): string {
    if (!p.active) return 'Accès retiré : la personne ne peut plus ouvrir l’application pour cette édition.';
    if (p.uid) return 'Compte activé : la personne voit ses rôles et son équipe dans l’application.';
    return `Compte pas encore créé : ses rôles${p.roles.includes('student') ? ' et son équipe' : ''} lui seront attribués dès qu’un compte sera créé avec cette adresse.`;
  }

  protected view(p: RosterEntry): void {
    this.viewingEmail.set(p.email);
  }

  protected async setActive(p: RosterEntry, active: boolean): Promise<void> {
    const eid = this.session.editionId();
    if (!eid || p.active === active) return;
    const team = p.teamId ? (this.teamById().get(p.teamId) ?? null) : null;
    const input: PersonInput = {
      email: p.email,
      firstName: p.firstName,
      lastName: p.lastName,
      program: p.program,
      roles: [...p.roles],
      active,
    };
    await this.ui.busy(() => this.rosterRepo.save(eid, input, p, team), {
      success: active ? 'Accès autorisé.' : 'Accès retiré.',
    });
  }

  protected async openMenu(): Promise<void> {
    const ro = this.session.readOnly();
    const choice = await this.ui.menu({
      header: 'Personnes',
      items: [
        ...(ro ? [] : [{ value: 'import' as const, label: 'Importer depuis Excel', icon: 'cloud-upload-outline' }]),
        { value: 'excel' as const, label: 'Exporter en Excel', icon: 'download-outline' },
      ],
    });
    if (choice === 'import') await this.router.navigateByUrl('/app/admin/people/import');
    else if (choice === 'excel') await this.exportExcel();
  }

  protected teamName(teamId: string | null): string {
    return teamId ? (this.teamById().get(teamId)?.name ?? '—') : '—';
  }

  protected rolesText(roles: readonly Role[]): string {
    return roles.map((r) => ROLE_LABELS[r]).join(', ') || '—';
  }

  // ── Editor ─────────────────────────────────────────────────────────────

  protected openNew(): void {
    this.editing.set(null);
    this.form.set(emptyForm());
  }

  protected openEdit(p: RosterEntry): void {
    this.viewingEmail.set(null);
    this.editing.set(p);
    this.form.set({
      email: p.email,
      firstName: p.firstName,
      lastName: p.lastName,
      program: p.program,
      roles: [...p.roles],
      active: p.active,
      teamId: p.teamId,
    });
  }

  protected close(): void {
    this.form.set(null);
    this.editing.set(null);
  }

  protected touch(): void {
    this.formVersion.update((v) => v + 1);
  }

  protected toggleRole(f: PersonForm, role: Role, on: boolean): void {
    f.roles = on ? [...new Set([...f.roles, role])] : f.roles.filter((r) => r !== role);
    this.touch();
  }

  protected readonly problems = computed(() => {
    this.formVersion();
    const f = this.form();
    if (!f) return [];
    const out: string[] = [];
    const email = normalizeEmail(f.email);
    const domains = this.session.edition()?.allowedEmailDomains ?? [];
    if (!isValidEmail(email)) out.push('Adresse e-mail invalide.');
    else if (domains.length > 0 && !domains.includes(email.split('@')[1]))
      out.push(`Domaine non autorisé (${domains.join(', ')}).`);
    if (!this.editing() && (this.roster() ?? []).some((p) => p.email === email))
      out.push('Cette personne existe déjà.');
    if (!f.firstName.trim() || !f.lastName.trim()) out.push('Nom et prénom obligatoires.');
    if (f.roles.length === 0) out.push('Choisissez au moins un rôle.');
    if (f.roles.includes('student') && !f.program) out.push('La formation est obligatoire pour un étudiant.');
    return out;
  });

  protected readonly warnings = computed(() => {
    this.formVersion();
    const f = this.form();
    const before = this.editing();
    const e = this.session.edition();
    if (!f || !e) return [];
    const out: string[] = [];
    const targetTeam = f.teamId ? this.teamById().get(f.teamId) : null;
    if (targetTeam && f.teamId !== before?.teamId) {
      const others = Object.entries(targetTeam.members)
        .filter(([email]) => email !== before?.email)
        .map(([, m]) => m);
      const check = canJoin(others, f.program, e.teamRules);
      if (!check.ok)
        out.push(
          `Composition : ${compositionIssueLabel(check.issue)} (l’affectation reste possible pour la coordination).`,
        );
    }
    if (before?.teamId && (!f.roles.includes('student') || !f.active)) {
      out.push('Cette personne reste membre de son équipe : retirez-la de l’équipe si nécessaire.');
    }
    return out;
  });

  protected async save(): Promise<void> {
    const f = this.form();
    const eid = this.session.editionId();
    if (!f || !eid || this.problems().length > 0) return;
    const before = this.editing();
    const input: PersonInput = {
      email: normalizeEmail(f.email),
      firstName: f.firstName,
      lastName: f.lastName,
      program: f.program,
      roles: f.roles,
      active: f.active,
    };
    const teams = this.teamById();
    const done = await this.ui.busy(
      async () => {
        const currentTeam = before?.teamId ? (teams.get(before.teamId) ?? null) : null;
        await this.rosterRepo.save(eid, input, before, currentTeam);
        // Team change (students only): the member snapshot uses the new data.
        const wantedTeamId = f.roles.includes('student') ? f.teamId : (before?.teamId ?? null);
        if (wantedTeamId !== (before?.teamId ?? null)) {
          const person: RosterEntry = {
            uid: before?.uid ?? null,
            email: input.email,
            firstName: input.firstName.trim(),
            lastName: input.lastName.trim(),
            program: input.program,
            roles: input.roles,
            active: input.active,
            teamId: before?.teamId ?? null,
          };
          // Counts of the previous team were just refreshed by save(): re-read them from the snapshot.
          const previous = currentTeam
            ? {
                ...currentTeam,
                members: {
                  ...currentTeam.members,
                  [person.email]: { firstName: person.firstName, lastName: person.lastName, program: person.program },
                },
              }
            : null;
          if (previous && currentTeam && currentTeam.members[person.email]?.program !== person.program) {
            const counts = { ...currentTeam.programCounts };
            const old = currentTeam.members[person.email]?.program;
            if (old) counts[old] = (counts[old] ?? 1) - 1;
            if (person.program) counts[person.program] = (counts[person.program] ?? 0) + 1;
            previous.programCounts = counts;
          }
          if (wantedTeamId) {
            const target = teams.get(wantedTeamId);
            if (target) await this.teamsRepo.addMember(eid, target, person, previous);
          } else if (previous) {
            await this.teamsRepo.removeMember(eid, previous, person.email);
          }
        }
        return true;
      },
      { success: before ? 'Modifications enregistrées.' : `Personne ajoutée : ${fullName(input)}.` },
    );
    if (done) this.close();
  }

  protected async remove(p: RosterEntry): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const team = p.teamId ? (this.teamById().get(p.teamId) ?? null) : null;
    const ok = await this.ui.confirm({
      header: `Retirer ${fullName(p)} de l’édition ?`,
      message: `Son accès à l’édition sera retiré${team ? ` et la personne sera retirée de l’équipe « ${team.name} »` : ''}. Les évaluations déjà saisies sont conservées.`,
      confirmText: 'Retirer',
      destructive: true,
    });
    if (!ok) return;
    const done = await this.ui.busy(() => this.rosterRepo.remove(eid, p, team).then(() => true), {
      success: 'Personne retirée de l’édition.',
    });
    if (done) {
      this.viewingEmail.set(null);
      this.close();
    }
  }

  // ── Export ─────────────────────────────────────────────────────────────

  protected async exportExcel(): Promise<void> {
    const rows = this.filtered().map((p) => ({
      Nom: p.lastName,
      Prénom: p.firstName,
      'Adresse institutionnelle': p.email,
      Formation: p.program ?? '',
      Rôles: this.rolesText(p.roles),
      Équipe: this.teamName(p.teamId),
      'Compte activé': !!p.uid,
      Actif: p.active,
    }));
    await this.ui.busy(() => this.exporter.excel(`personnes-${stamp()}`, [{ name: 'Personnes', rows }]));
  }
}

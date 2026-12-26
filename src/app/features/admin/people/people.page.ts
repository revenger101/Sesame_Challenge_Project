import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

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
import { MeButtonComponent } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

type StatusFilter = 'all' | 'noTeam' | 'notActivated' | 'disabled';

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
  imports: [MeButtonComponent, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Personnes</ion-title>
        <ion-buttons slot="end">
          <ion-button
            routerLink="/app/admin/people/import"
            [disabled]="session.readOnly()"
            title="Importer depuis Excel"
            aria-label="Importer depuis Excel"
            ><ion-icon slot="start" name="cloud-upload-outline" /><span class="btn-label">Importer</span></ion-button
          >
          <ion-button (click)="exportExcel()" title="Exporter en Excel" aria-label="Exporter en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <ion-button
            class="act"
            color="primary"
            fill="solid"
            (click)="openNew()"
            [disabled]="session.readOnly()"
            title="Ajouter une personne"
            aria-label="Ajouter une personne"
            ><ion-icon slot="start" name="person-add-outline" /><span class="btn-label">Ajouter</span></ion-button
          >
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        <div class="filters">
          <ion-searchbar
            placeholder="Nom, prénom ou e-mail"
            [debounce]="200"
            [value]="search()"
            (ionInput)="search.set($event.detail.value ?? '')"
          />
          <ion-select
            label="Rôle"
            interface="popover"
            [value]="roleFilter()"
            (ionChange)="roleFilter.set($event.detail.value)"
          >
            <ion-select-option value="">Tous</ion-select-option>
            @for (r of roles; track r) {
              <ion-select-option [value]="r">{{ roleLabels[r] }}</ion-select-option>
            }
          </ion-select>
          <ion-select
            label="Formation"
            interface="popover"
            [value]="programFilter()"
            (ionChange)="programFilter.set($event.detail.value)"
          >
            <ion-select-option value="">Toutes</ion-select-option>
            @for (p of programs(); track p.id) {
              <ion-select-option [value]="p.id">{{ p.id }}</ion-select-option>
            }
          </ion-select>
          <ion-select
            label="Statut"
            interface="popover"
            [value]="statusFilter()"
            (ionChange)="statusFilter.set($event.detail.value)"
          >
            <ion-select-option value="all">Tous</ion-select-option>
            <ion-select-option value="noTeam">Étudiants sans équipe</ion-select-option>
            <ion-select-option value="notActivated">Compte non activé</ion-select-option>
            <ion-select-option value="disabled">Accès désactivé</ion-select-option>
          </ion-select>
          <span class="filters__count" [class.is-loading]="roster() === undefined"
            >{{ filtered().length === (roster() ?? []).length ? '' : filtered().length + ' / '
            }}{{ (roster() ?? []).length | counted: 'personne' }}</span
          >
        </div>

        @if (roster() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (filtered().length === 0) {
          <div class="empty">
            <ion-icon name="people-outline" />
            {{
              (roster() ?? []).length
                ? 'Aucune personne ne correspond à ces filtres.'
                : 'Aucune personne. Importez la liste des étudiants depuis Excel.'
            }}
          </div>
        } @else {
          <div class="table-wrap">
            <table class="data data--cards">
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
                  <tr class="clickable" tabindex="0" (click)="openEdit(p)" (keydown.enter)="openEdit(p)">
                    <td>
                      <div class="who">
                        <app-avatar [name]="p | fullName" />
                        <div class="who__text">
                          <span class="who__name">{{ p.lastName }} {{ p.firstName }}</span>
                          @if (!p.active) {
                            <ion-badge color="danger">désactivé</ion-badge>
                          }
                          <div class="small muted break">{{ p.email }}</div>
                        </div>
                      </div>
                    </td>
                    <td data-label="Formation" [class.td-empty]="!p.program">{{ p.program || '—' }}</td>
                    <td data-label="Rôles">{{ rolesText(p.roles) }}</td>
                    <td data-label="Équipe" [class.td-empty]="!p.teamId">{{ teamName(p.teamId) }}</td>
                    <td data-label="Compte">
                      <ion-badge [color]="p.uid ? 'success' : 'medium'">{{
                        p.uid ? 'Activé' : 'En attente'
                      }}</ion-badge>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>

      <!-- Person editor -->
      <ion-modal aria-label="Fiche de la personne" [isOpen]="!!form()" (didDismiss)="close()" class="modal-wide">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-title>{{ editing() ? 'Modifier la personne' : 'Ajouter une personne' }}</ion-title>
              <ion-buttons slot="end"><ion-button (click)="close()">Fermer</ion-button></ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (form(); as f) {
              <!-- ionInput/ionChange bubble here after ngModel has updated the form: re-run validation. -->
              <div class="form-grid" (ionInput)="touch()" (ionChange)="touch()">
                <ion-item class="span">
                  <ion-input
                    label="Adresse e-mail"
                    labelPlacement="stacked"
                    type="email"
                    [readonly]="!!editing()"
                    [(ngModel)]="f.email"
                  />
                </ion-item>
                <ion-item><ion-input label="Prénom" labelPlacement="stacked" [(ngModel)]="f.firstName" /></ion-item>
                <ion-item><ion-input label="Nom" labelPlacement="stacked" [(ngModel)]="f.lastName" /></ion-item>
                <ion-item [class.span]="!f.roles.includes('student')">
                  <ion-select label="Formation" labelPlacement="stacked" [(ngModel)]="f.program" interface="popover">
                    <ion-select-option [value]="null">—</ion-select-option>
                    @for (p of programs(); track p.id) {
                      <ion-select-option [value]="p.id">{{ p.id }} — {{ p.label }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                @if (f.roles.includes('student')) {
                  <ion-item>
                    <ion-select label="Équipe" labelPlacement="stacked" [(ngModel)]="f.teamId" interface="popover">
                      <ion-select-option [value]="null">Sans équipe</ion-select-option>
                      @for (t of sortedTeams(); track t.id) {
                        <ion-select-option [value]="t.id">{{ t.name }} ({{ t.memberEmails.length }})</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                }
                <div class="span">
                  <div class="field-label">Rôles</div>
                  <div class="check-grid">
                    @for (r of roles; track r) {
                      <ion-item>
                        <ion-checkbox
                          [checked]="f.roles.includes(r)"
                          (ionChange)="toggleRole(f, r, $event.detail.checked)"
                          >{{ roleLabels[r] }}</ion-checkbox
                        >
                      </ion-item>
                    }
                  </div>
                </div>
                <ion-item class="field-toggle span">
                  <ion-toggle [(ngModel)]="f.active">Accès autorisé</ion-toggle>
                </ion-item>
              </div>

              @if (problems().length > 0) {
                <div class="callout callout--warning">
                  <strong>Avant d’enregistrer :</strong>
                  <ul>
                    @for (problem of problems(); track problem) {
                      <li>{{ problem }}</li>
                    }
                  </ul>
                </div>
              }
              @for (w of warnings(); track w) {
                <div class="callout callout--warning">{{ w }}</div>
              }
              @if (editing(); as before) {
                <p class="hint">
                  Compte {{ before.uid ? 'activé le ' + (before.linkedAt | frDate) : 'pas encore activé' }} · créé le
                  {{ before.createdAt | frDate }}
                </p>
              }

              <div class="form-actions">
                @if (editing(); as before) {
                  <ion-button color="danger" fill="clear" (click)="remove(before)" [disabled]="session.readOnly()"
                    ><ion-icon slot="start" name="trash-outline" />Supprimer</ion-button
                  >
                }
                <ion-button (click)="save()" [disabled]="problems().length > 0 || session.readOnly()"
                  >Enregistrer</ion-button
                >
              </div>
            }
          </ion-content>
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
  protected readonly statusFilter = signal<StatusFilter>('all');

  protected readonly form = signal<PersonForm | null>(null);
  protected readonly editing = signal<RosterEntry | null>(null);
  /** Bumped on every form edit so that validation re-runs (ngModel mutates the form object in place). */
  private readonly formVersion = signal(0);

  protected readonly programs = computed(() => this.session.edition()?.programs ?? []);
  private readonly teamById = computed(() => new Map((this.teams() ?? []).map((t) => [t.id, t])));
  protected readonly sortedTeams = computed(() =>
    [...(this.teams() ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
  );

  protected readonly filtered = computed(() => {
    const q = normalizeKey(this.search());
    const role = this.roleFilter();
    const program = this.programFilter();
    const status = this.statusFilter();
    const teams = this.teamById();
    return [...(this.roster() ?? [])]
      .filter(
        (p) =>
          !q ||
          normalizeKey(`${p.firstName}${p.lastName}${p.email}`).includes(q) ||
          normalizeKey(`${p.lastName}${p.firstName}`).includes(q),
      )
      .filter((p) => !role || p.roles.includes(role))
      .filter((p) => !program || p.program === program)
      .filter((p) => {
        switch (status) {
          case 'noTeam':
            return p.active && p.roles.includes('student') && (!p.teamId || !teams.has(p.teamId));
          case 'notActivated':
            return !p.uid;
          case 'disabled':
            return !p.active;
          default:
            return true;
        }
      })
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
  });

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
      header: `Supprimer ${fullName(p)} ?`,
      message: `Son accès à l’édition sera retiré${team ? ` et la personne sera retirée de l’équipe « ${team.name} »` : ''}. Les évaluations déjà saisies sont conservées.`,
      confirmText: 'Supprimer',
      destructive: true,
    });
    if (!ok) return;
    const done = await this.ui.busy(() => this.rosterRepo.remove(eid, p, team).then(() => true), {
      success: 'Personne supprimée.',
    });
    if (done) this.close();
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

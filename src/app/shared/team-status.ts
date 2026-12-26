import { checkComposition } from '../domain/composition';
import type { ColorName, Edition, Team } from '../domain/models';

/** Badge style of a colour chosen by the coordination (deposit statuses). */
const BADGE: Record<ColorName, string> = {
  success: 'ds-badge--ok',
  warning: 'ds-badge--warn',
  danger: 'ds-badge--danger',
  primary: 'ds-badge--info',
  secondary: 'ds-badge--info',
  tertiary: 'ds-badge--info',
  medium: '',
};

export function badgeClass(color: ColorName): string {
  return `ds-badge ${BADGE[color]}`.trim();
}

export interface TeamBadge {
  label: string;
  cls: string;
  /** Shows a check mark: the point is done. */
  ok: boolean;
}

export interface TeamStatus {
  badges: TeamBadge[];
  /** Points the team still has to deal with, in plain words, most important first. */
  todo: string[];
}

/**
 * The three state badges of a team (composition, project sheet, Moodle
 * deposit), with the same words as the students' « Mon équipe » screen.
 */
export function teamStatus(team: Team, edition: Edition | null): TeamStatus {
  const badges: TeamBadge[] = [];
  const todo: string[] = [];

  if (edition) {
    const r = checkComposition(Object.values(team.members), edition.teamRules);
    const incompleteOnly = r.incompleteOnly;
    badges.push({
      label: r.compliant ? 'Conforme' : incompleteOnly ? 'Incomplète' : 'Non conforme',
      cls: r.compliant
        ? 'ds-badge ds-badge--ok'
        : incompleteOnly
          ? 'ds-badge ds-badge--warn'
          : 'ds-badge ds-badge--danger',
      ok: r.compliant,
    });
    if (!r.compliant) todo.push(incompleteOnly ? 'Équipe incomplète' : 'Composition non conforme');
  }

  const s = team.sheet;
  const sheetEmpty = !s.title && !s.need && !s.solution;
  const sheetDone = !!(s.title && s.need && s.solution);
  badges.push({
    label: sheetDone ? 'Fiche projet' : sheetEmpty ? 'Fiche projet vide' : 'Fiche à compléter',
    cls: sheetDone ? 'ds-badge ds-badge--ok' : 'ds-badge ds-badge--warn',
    ok: sheetDone,
  });
  if (!sheetDone) todo.push(sheetEmpty ? 'Fiche projet non renseignée' : 'Fiche projet à compléter');

  const deposit = team.depositStatus ? edition?.depositStatuses.find((d) => d.id === team.depositStatus) : undefined;
  if (deposit) {
    badges.push({ label: `Dépôt : ${deposit.label}`, cls: badgeClass(deposit.color), ok: deposit.color === 'success' });
    if (deposit.color === 'danger' || deposit.color === 'warning') todo.push(`Dépôt : ${deposit.label.toLowerCase()}`);
  } else if (!s.moodleUrl) {
    badges.push({ label: 'Dépôt à faire', cls: 'ds-badge', ok: false });
  } else {
    badges.push({ label: 'Lien Moodle déposé', cls: 'ds-badge ds-badge--info', ok: false });
  }

  return { badges, todo };
}

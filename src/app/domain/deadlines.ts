import { checkComposition } from './composition';
import { sheetComplete } from './kpi';
import type { Edition, RosterEntry, Team } from './models';

/** A deadline of the edition, and the people who still have something to do before it. */
export interface DeadlineNotice {
  key: string;
  title: string;
  at: Date;
  body: string;
  link: string;
  recipients: string[];
}

type DeadlineTeam = Pick<Team, 'id' | 'memberEmails' | 'members' | 'sheet'>;

/**
 * Reminders of the important deadlines (spec section 9). Only the people
 * concerned hear about one: nobody is told to find a team when they have one.
 */
export function deadlineNotices(
  edition: Pick<Edition, 'phase' | 'archived' | 'dates' | 'teamRules'>,
  roster: readonly Pick<RosterEntry, 'email' | 'active' | 'roles' | 'teamId'>[],
  teams: readonly DeadlineTeam[],
): DeadlineNotice[] {
  if (edition.archived) return [];
  const out: DeadlineNotice[] = [];
  const { registrationDeadline, sheetDeadline } = edition.dates;

  if (registrationDeadline && edition.phase === 'registration') {
    out.push(
      {
        key: 'deadline_noTeam',
        title: 'Clôture des inscriptions',
        at: registrationDeadline,
        body: 'Vous n’avez pas encore d’équipe. Créez-en une ou acceptez une invitation ; ensuite, la coordination vous affectera à une équipe.',
        link: '/app/team',
        recipients: roster.filter((p) => p.active && p.roles.includes('student') && !p.teamId).map((p) => p.email),
      },
      {
        key: 'deadline_incompleteTeam',
        title: 'Clôture des inscriptions',
        at: registrationDeadline,
        body: 'La composition de votre équipe n’est pas encore conforme aux règles du Challenge. Vérifiez-la avant la clôture.',
        link: '/app/team',
        recipients: members(
          teams.filter((t) => !checkComposition(Object.values(t.members), edition.teamRules).compliant),
        ),
      },
    );
  }

  if (sheetDeadline && edition.phase !== 'closed') {
    out.push({
      key: 'deadline_sheet',
      title: 'Fiche projet à compléter',
      at: sheetDeadline,
      body: 'La fiche projet de votre équipe est incomplète. Elle ne sera plus modifiable après cette date.',
      link: '/app/team',
      recipients: members(teams.filter((t) => !sheetComplete(t))),
    });
  }

  return out.filter((n) => n.recipients.length > 0);
}

function members(teams: readonly DeadlineTeam[]): string[] {
  return [...new Set(teams.flatMap((t) => t.memberEmails))];
}

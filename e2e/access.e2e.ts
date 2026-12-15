import { current, editionDocs, expect, open, signIn, test } from './fixtures';

/**
 * Every role opens every screen it may open, without an error, and is turned
 * away from a few it may not. The security rules are tested separately
 * (tests/rules): this checks what people actually see.
 */
const ADMIN_SCREENS = [
  'admin/dashboard',
  'admin/people',
  'admin/people/import',
  'admin/teams',
  'admin/teams/auto',
  'admin/teams/team-1',
  'admin/workshops',
  'admin/attendance',
  'admin/attendance/workshop/w-bmc',
  'admin/slots',
  'admin/evaluations',
  'admin/results',
  'admin/settings',
  'admin/broadcast',
  'admin/exports',
  'admin/audit',
];
const ADMIN_ONLY = ['admin/editions', 'admin/errors', 'admin/admins'];
const EVERYONE = ['home', 'calendar', 'inbox', 'profile'];

interface Plan {
  role: string;
  email: string;
  allow: (evals: { jury: string; jurySupervision: string; supervisor: string }) => string[];
  deny: string[];
}

const PLANS: Plan[] = [
  {
    role: 'administrator',
    email: 'admin@sesame.com.tn',
    allow: (e) => [...EVERYONE, ...ADMIN_SCREENS, ...ADMIN_ONLY, 'supervision', `evaluations/${e.jury}`],
    deny: [],
  },
  {
    role: 'coordinator',
    email: 'coordination@sesame.com.tn',
    allow: () => [...EVERYONE, ...ADMIN_SCREENS],
    deny: ADMIN_ONLY,
  },
  {
    role: 'supervisor',
    email: 'encadrant1@sesame.com.tn',
    allow: () => [...EVERYONE, 'supervision'],
    deny: ['admin/dashboard', 'evaluations', 'team'],
  },
  {
    role: 'supervisor who also evaluates',
    email: 'encadrant3@sesame.com.tn',
    allow: (e) => [...EVERYONE, 'supervision', 'evaluations', `evaluations/${e.supervisor}`],
    deny: ['admin/people'],
  },
  {
    role: 'jury member',
    email: 'jury1@sesame.com.tn',
    allow: (e) => [...EVERYONE, 'evaluations', `evaluations/${e.jury}`, `supervision/${e.jurySupervision}`],
    deny: ['admin/dashboard', 'supervision'],
  },
  {
    role: 'expert',
    email: 'expert1@sesame.com.tn',
    allow: () => [...EVERYONE, 'slots'],
    deny: ['admin/dashboard', 'team', 'evaluations'],
  },
  {
    role: 'student',
    email: 'etudiant.ing4@sesame.com.tn',
    allow: () => [...EVERYONE, 'team', 'slots'],
    deny: ['admin/dashboard', 'admin/people', 'admin/results', 'evaluations', 'supervision'],
  },
  {
    role: 'student without a team',
    email: 'etudiant.sans.equipe@sesame.com.tn',
    allow: () => [...EVERYONE, 'team', 'slots'],
    deny: ['admin/dashboard'],
  },
];

for (const plan of PLANS) {
  test(`${plan.role}: allowed screens open, others are refused`, async ({ page }) => {
    test.slow();
    const evaluations = await editionDocs('evaluations');
    const jury = evaluations.find((e) => e['evaluatorEmail'] === 'jury1@sesame.com.tn')!;
    const supervisor = evaluations.find((e) => e['evaluatorEmail'] === 'encadrant3@sesame.com.tn')!;
    const ids = { jury: jury.id, jurySupervision: String(jury['teamId']), supervisor: supervisor.id };

    await signIn(page, plan.email);
    for (const route of plan.allow(ids)) {
      await test.step(route, async () => {
        await open(page, route);
        await expect(page, `${route} stays open`).toHaveURL(new RegExp(`/app/${route}$`));
        await expect(current(page).locator('.callout--danger'), `${route} shows no error`).toHaveCount(0);
      });
    }
    for (const route of plan.deny) {
      await test.step(`refused: ${route}`, async () => {
        await open(page, route);
        await expect(page, `${route} is refused`).not.toHaveURL(new RegExp(`/app/${route}$`));
      });
    }
  });
}

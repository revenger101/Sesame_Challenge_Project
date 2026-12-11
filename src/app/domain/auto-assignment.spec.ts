import { planAutoAssignment, type Candidate, type ExistingTeam } from './auto-assignment';
import { edition } from './testing/fixtures';

const rules = edition().teamRules;
const options = { createTeams: true, forcePlacement: false, newTeamPrefix: 'Équipe', seed: 42 };

function students(program: string, n: number, prefix = program.toLowerCase()): Candidate[] {
  return Array.from({ length: n }, (_, i) => ({
    email: `${prefix}${String(i).padStart(3, '0')}@sesame.com.tn`,
    firstName: 'P',
    lastName: `${program}${i}`,
    program,
  }));
}

describe('planAutoAssignment', () => {
  it('builds the target split from the spec: 96 ING4 + 42 LM3 → 24 teams, 18 with 2 LM3 and 6 with 1', () => {
    const plan = planAutoAssignment([], [...students('ING4', 96), ...students('LM3', 42)], rules, options);
    expect(plan.unplaced).toEqual([]);
    expect(plan.stats.newTeams).toBe(24);
    expect(plan.stats.compliantAfter).toBe(24);
    const lm3 = plan.teams.map((t) => t.members.filter((m) => m.program === 'LM3').length);
    expect(lm3.filter((n) => n === 2)).toHaveLength(18);
    expect(lm3.filter((n) => n === 1)).toHaveLength(6);
    expect(plan.teams.every((t) => t.members.filter((m) => m.program === 'ING4').length === 4)).toBe(true);
  });

  it('only places students without a team and completes existing teams first', () => {
    const existing: ExistingTeam[] = [
      { id: 'a', name: 'Alpha', members: students('ING4', 3, 'alpha') },
      { id: 'b', name: 'Beta', members: [...students('ING4', 4, 'beta'), ...students('LM3', 1, 'betal')] },
    ];
    const plan = planAutoAssignment(existing, [...students('ING4', 1), ...students('LM3', 2)], rules, options);
    const alpha = plan.teams.find((t) => t.id === 'a')!;
    const beta = plan.teams.find((t) => t.id === 'b')!;
    // Alpha is completed first (1 ING4 + 1 LM3); the spare LM3 then goes to the team
    // with the fewest LM3 — both have 1 and the same size, so the name decides.
    expect(alpha.added.map((m) => m.program).sort()).toEqual(['ING4', 'LM3', 'LM3']);
    expect(alpha.report.compliant).toBe(true);
    expect(beta.added).toEqual([]);
    // Existing members never move.
    expect(alpha.members.slice(0, 3)).toEqual(existing[0].members);
    expect(plan.assignments).toHaveLength(3);
    expect(plan.stats.newTeams).toBe(0);
  });

  it('reports students who cannot be placed instead of breaking maximums', () => {
    const full: ExistingTeam[] = [
      { id: 'a', name: 'Alpha', members: [...students('ING4', 4, 'x'), ...students('LM3', 2, 'y')] },
    ];
    const plan = planAutoAssignment(full, students('ING4', 2), rules, { ...options, createTeams: false });
    expect(plan.assignments).toEqual([]);
    expect(plan.unplaced.map((u) => u.reason)).toEqual(['no_capacity', 'no_capacity']);
  });

  it('forcePlacement puts leftovers in the smallest teams (flagged non-compliant)', () => {
    const full: ExistingTeam[] = [
      { id: 'a', name: 'Alpha', members: [...students('ING4', 4, 'x'), ...students('LM3', 2, 'y')] },
      { id: 'b', name: 'Beta', members: [...students('ING4', 4, 'z'), ...students('LM3', 1, 'w')] },
    ];
    const plan = planAutoAssignment(full, students('ING4', 1), rules, { ...options, forcePlacement: true });
    expect(plan.unplaced).toEqual([]);
    const beta = plan.teams.find((t) => t.id === 'b')!;
    expect(beta.added).toHaveLength(1);
    expect(beta.report.compliant).toBe(false);
  });

  it('groups isolated programs in their own teams', () => {
    const plan = planAutoAssignment(
      [],
      [...students('ISIPA', 8), ...students('ING4', 4), ...students('LM3', 1)],
      rules,
      options,
    );
    const isipaTeams = plan.teams.filter((t) => t.members.some((m) => m.program === 'ISIPA'));
    expect(isipaTeams).toHaveLength(2);
    expect(isipaTeams.every((t) => t.members.every((m) => m.program === 'ISIPA'))).toBe(true);
    expect(isipaTeams.map((t) => t.members.length).sort()).toEqual([4, 4]);
    expect(plan.unplaced).toEqual([]);
  });

  it('flags students with no or unknown program', () => {
    const plan = planAutoAssignment(
      [],
      [
        { email: 'n@x.tn', firstName: 'N', lastName: 'N', program: null },
        { email: 'm@x.tn', firstName: 'M', lastName: 'M', program: 'MBA' },
      ],
      rules,
      options,
    );
    expect(plan.unplaced.map((u) => u.reason).sort()).toEqual(['no_program', 'program_not_allowed']);
  });

  it('is deterministic for a given seed and picks unused team names', () => {
    const existing: ExistingTeam[] = [{ id: 'a', name: 'Équipe 1', members: [] }];
    const input = [...students('ING4', 8), ...students('LM3', 2)];
    const p1 = planAutoAssignment(existing, input, rules, options);
    const p2 = planAutoAssignment(existing, input, rules, options);
    expect(p1.assignments).toEqual(p2.assignments);
    expect(p1.teams.filter((t) => t.isNew).map((t) => t.name)).not.toContain('Équipe 1');
  });
});

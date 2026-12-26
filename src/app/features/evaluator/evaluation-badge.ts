import type { Evaluation } from '../../domain/models';

/**
 * State of a passage for the evaluator, in three words: À faire, En cours
 * (a draft is saved), Validée. The rare cases keep their own name.
 */
export function evaluationBadge(ev: Evaluation): { label: string; cls: string } {
  if (ev.status === 'evaluator_absent') return { label: 'Évaluateur absent', cls: 'ds-badge' };
  if (ev.locked) {
    return ev.status === 'team_absent'
      ? { label: 'Équipe absente', cls: 'ds-badge ds-badge--danger' }
      : { label: 'Validée', cls: 'ds-badge ds-badge--ok' };
  }
  if (ev.status === 'team_absent') return { label: 'Équipe absente', cls: 'ds-badge ds-badge--warn' };
  if (ev.status === 'in_progress') return { label: 'En cours', cls: 'ds-badge ds-badge--info' };
  return { label: 'À faire', cls: 'ds-badge' };
}

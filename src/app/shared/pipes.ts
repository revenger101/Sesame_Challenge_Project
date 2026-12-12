import { Pipe, type PipeTransform } from '@angular/core';

import {
  ATTENDANCE_LABELS,
  AUDIENCE_LABELS,
  EVALUATION_STATUS_LABELS,
  INVITATION_STATUS_LABELS,
  PHASE_LABELS,
  ROLE_LABELS,
  STAGE_LABELS,
  WORKSHOP_KIND_LABELS,
} from '../core/i18n/fr';
import { fullName } from '../domain/models';
import { counted } from '../domain/plural';

import { formatDate, formatGrade, formatPercent, type DateFormat } from './format';

@Pipe({ name: 'frDate' })
export class FrDatePipe implements PipeTransform {
  transform(value: Date | null | undefined, format: DateFormat = 'datetime', end?: Date | null): string {
    return formatDate(value, format, end);
  }
}

@Pipe({ name: 'grade' })
export class GradePipe implements PipeTransform {
  transform(value: number | null | undefined, decimals = 2): string {
    return formatGrade(value, decimals);
  }
}

@Pipe({ name: 'pct' })
export class PctPipe implements PipeTransform {
  transform(value: number | null | undefined, decimals = 0): string {
    return formatPercent(value, decimals);
  }
}

@Pipe({ name: 'fullName' })
export class FullNamePipe implements PipeTransform {
  transform(value: { firstName?: string; lastName?: string } | null | undefined): string {
    return fullName(value);
  }
}

/** `{{ n | counted: 'étudiant' }}` → `6 étudiants` */
@Pipe({ name: 'counted' })
export class CountedPipe implements PipeTransform {
  transform(n: number, singular: string, plural?: string): string {
    return counted(n, singular, plural);
  }
}

const DICTIONARIES = {
  role: ROLE_LABELS,
  phase: PHASE_LABELS,
  evaluationStatus: EVALUATION_STATUS_LABELS,
  stage: STAGE_LABELS,
  invitationStatus: INVITATION_STATUS_LABELS,
  attendance: ATTENDANCE_LABELS,
  workshopKind: WORKSHOP_KIND_LABELS,
  audience: AUDIENCE_LABELS,
} as const;

export type Dictionary = keyof typeof DICTIONARIES;

/** `{{ status | label: 'evaluationStatus' }}` */
@Pipe({ name: 'label' })
export class LabelPipe implements PipeTransform {
  transform(value: string | null | undefined, dictionary: Dictionary): string {
    if (!value) return '—';
    return (DICTIONARIES[dictionary] as Record<string, string>)[value] ?? value;
  }
}

export const SHARED_PIPES = [FrDatePipe, GradePipe, PctPipe, FullNamePipe, LabelPipe, CountedPipe] as const;

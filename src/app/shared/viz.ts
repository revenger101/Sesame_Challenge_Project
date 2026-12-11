import { Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { formatGrade, formatPercent } from './format';

/**
 * Minimal chart primitives for the dashboard (no chart library):
 *  - stat tile: one headline number,
 *  - bar list: one series compared by magnitude (one hue, value at the tip),
 *  - meter list: ratios against a whole, the fill carrying severity.
 * Colours and marks are defined once in global.scss (`.viz` scope, light/dark).
 * Every value is printed, so nothing depends on hovering.
 */

export type VizFormat = 'int' | 'grade' | 'pct';
export type Severity = 'normal' | 'warning' | 'critical';

function display(value: number | null, format: VizFormat, decimals = 2): string {
  if (value === null) return '—';
  if (format === 'pct') return formatPercent(value);
  if (format === 'grade') return formatGrade(value, decimals);
  return new Intl.NumberFormat('fr-FR').format(value);
}

@Component({
  selector: 'app-stat-tile',
  imports: [IonIcon],
  host: { class: 'viz-tile', role: 'group', '[attr.aria-label]': 'label() + " : " + value()' },
  template: `
    <div class="viz-tile__label">
      @if (icon()) {
        <ion-icon [name]="icon()" aria-hidden="true" />
      }
      {{ label() }}
    </div>
    <div class="viz-tile__value">{{ value() }}</div>
    @if (sub()) {
      <div class="viz-tile__sub">{{ sub() }}</div>
    }
  `,
})
export class StatTileComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly sub = input<string>('');
  readonly icon = input<string>('');
}

export interface BarRow {
  key: string;
  label: string;
  value: number;
  /** Extra text for the tooltip / screen readers. */
  hint?: string;
}

@Component({
  selector: 'app-bar-list',
  template: `
    @if (rows().length === 0) {
      <p class="muted small">{{ empty() }}</p>
    } @else {
      <div class="viz-bars" role="list">
        @for (row of scaled(); track row.key) {
          <div class="viz-bar-row" role="listitem" tabindex="0" [attr.title]="row.tip" [attr.aria-label]="row.tip">
            <span class="viz-bar-row__label">{{ row.label }}</span>
            <span class="viz-bar-row__track"><span class="viz-bar-row__fill" [style.width.%]="row.width"></span></span>
            <span class="viz-bar-row__value">{{ row.text }}</span>
          </div>
        }
      </div>
    }
  `,
})
export class BarListComponent {
  readonly rows = input.required<readonly BarRow[]>();
  readonly format = input<VizFormat>('int');
  /** Scale maximum; defaults to the largest value. */
  readonly max = input<number | null>(null);
  /** Ranked (largest first) for nominal categories; keep order for ordered ones. */
  readonly ranked = input(false);
  readonly decimals = input(2);
  readonly empty = input('Aucune donnée.');

  protected readonly scaled = computed(() => {
    const rows = this.ranked() ? [...this.rows()].sort((a, b) => b.value - a.value) : this.rows();
    const max = this.max() ?? Math.max(0, ...rows.map((r) => r.value));
    return rows.map((r) => {
      const text = display(r.value, this.format(), this.decimals());
      return {
        ...r,
        text,
        width: max > 0 ? Math.max(0, Math.min(100, (r.value / max) * 100)) : 0,
        tip: `${r.label} : ${text}${r.hint ? ' — ' + r.hint : ''}`,
      };
    });
  });
}

export interface MeterRow {
  key: string;
  label: string;
  /** 0..1, or null when there is nothing to measure yet. */
  ratio: number | null;
  /** e.g. "42 / 60" */
  detail?: string;
  severity?: Severity;
}

const SEVERITY_ICON: Record<Severity, string> = {
  normal: '',
  warning: 'warning-outline',
  critical: 'alert-circle-outline',
};
const SEVERITY_TEXT: Record<Severity, string> = { normal: '', warning: 'À surveiller', critical: 'Critique' };

@Component({
  selector: 'app-meter-list',
  imports: [IonIcon],
  template: `
    <div class="viz-meters" role="list">
      @for (row of view(); track row.key) {
        <div
          role="listitem"
          tabindex="0"
          [attr.title]="row.tip"
          [attr.aria-label]="row.tip"
          [class]="'viz-meter viz-meter--' + row.severity"
        >
          <div class="viz-meter__head">
            <span class="viz-meter__label">
              @if (row.icon) {
                <ion-icon [name]="row.icon" aria-hidden="true" />
              }
              {{ row.label }}
            </span>
            <span class="viz-meter__figure">
              {{ row.text }}
              @if (row.detail) {
                <span class="muted small">({{ row.detail }})</span>
              }
            </span>
          </div>
          <div class="viz-meter__track"><div class="viz-meter__fill" [style.width.%]="row.width"></div></div>
        </div>
      }
    </div>
  `,
})
export class MeterListComponent {
  readonly rows = input.required<readonly MeterRow[]>();

  protected readonly view = computed(() =>
    this.rows().map((r) => {
      const severity = r.severity ?? 'normal';
      const text = formatPercent(r.ratio);
      return {
        ...r,
        severity,
        icon: SEVERITY_ICON[severity],
        text,
        width: r.ratio === null ? 0 : Math.max(0, Math.min(100, r.ratio * 100)),
        tip: `${r.label} : ${text}${r.detail ? ' (' + r.detail + ')' : ''}${SEVERITY_TEXT[severity] ? ' — ' + SEVERITY_TEXT[severity] : ''}`,
      };
    }),
  );
}

export const VIZ = [StatTileComponent, BarListComponent, MeterListComponent] as const;

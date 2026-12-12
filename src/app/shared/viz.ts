import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';

import { formatGrade, formatPercent } from './format';

/**
 * Chart primitives of the dashboard (no chart library):
 *  - stat tile: one headline number,
 *  - bar list: one series compared by magnitude (one hue, value at the tip),
 *  - meter list: ratios against a whole, the fill carrying severity,
 *  - part list: a total per category and the part of it that is done,
 *  - split bar: one whole divided into named states,
 *  - column chart: an ordered series (days, grade buckets).
 * Colours and marks are defined once in theme/_viz.scss (`.viz` scope).
 * Every value is printed, so nothing depends on hovering: tooltips only add context.
 */

export type VizFormat = 'int' | 'grade' | 'pct';
export type Severity = 'normal' | 'warning' | 'critical';

function display(value: number | null, format: VizFormat, decimals = 2): string {
  if (value === null) return '—';
  if (format === 'pct') return formatPercent(value);
  if (format === 'grade') return formatGrade(value, decimals);
  return new Intl.NumberFormat('fr-FR').format(value);
}

/** A share of `max` as a CSS percentage, clamped to 0–100. */
function percentOf(value: number | null, max: number): number {
  return value === null || max <= 0 ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
}

const SEVERITY_ICON: Record<Severity, string> = {
  normal: '',
  warning: 'warning-outline',
  critical: 'alert-circle-outline',
};
const SEVERITY_TEXT: Record<Severity, string> = { normal: '', warning: 'À surveiller', critical: 'Critique' };

@Component({
  selector: 'app-stat-tile',
  imports: [IonIcon, RouterLink],
  host: {
    role: 'group',
    '[class]': "'viz-tile viz-tile--' + tone() + (hero() ? ' viz-tile--hero' : '')",
    '[attr.aria-label]': 'description()',
  },
  template: `
    <div class="viz-tile__label">
      @if (link()) {
        <a class="viz-tile__link" [routerLink]="link()">{{ label() }}</a>
      } @else {
        {{ label() }}
      }
    </div>
    @if (icon()) {
      <span class="viz-tile__icon" aria-hidden="true"><ion-icon [name]="toneIcon() || icon()" /></span>
    }
    <div class="viz-tile__value">
      {{ value() }}
      @if (unit()) {
        <small>{{ unit() }}</small>
      }
    </div>
    @if (sub()) {
      <div class="viz-tile__sub">{{ sub() }}</div>
    }
    @if (ratio() !== null) {
      <div class="viz-tile__meter" aria-hidden="true"><span [style.width.%]="width()"></span></div>
    }
  `,
})
export class StatTileComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  /** Small text after the number, e.g. "/ 18". */
  readonly unit = input<string>('');
  readonly sub = input<string>('');
  readonly icon = input<string>('');
  /** Makes the whole tile lead to this page. */
  readonly link = input<string>('');
  /** 0..1: draws a thin progress line at the bottom of the tile. */
  readonly ratio = input<number | null>(null);
  readonly tone = input<Severity>('normal');
  /** The one number the dashboard leads with. */
  readonly hero = input(false);

  protected readonly width = computed(() => percentOf(this.ratio(), 1));
  protected readonly toneIcon = computed(() => SEVERITY_ICON[this.tone()]);
  protected readonly description = computed(() =>
    [`${this.label()} : ${this.value()} ${this.unit()}`.trim(), this.sub(), SEVERITY_TEXT[this.tone()]]
      .filter(Boolean)
      .join(', '),
  );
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
      <p class="viz-empty">{{ empty() }}</p>
    } @else {
      <div class="viz-bars" [class.viz-bars--split]="split()" role="list">
        @for (row of scaled(); track row.key) {
          <div class="viz-bar-row" role="listitem" tabindex="0" [attr.data-tip]="row.tip" [attr.aria-label]="row.tip">
            <span class="viz-bar-row__label">{{ row.label }}</span>
            <span class="viz-bar-row__track"><span class="viz-bar-row__fill" [style.width.%]="row.width"></span></span>
            <span class="viz-bar-row__value" [class.viz-zero]="row.value === 0">{{ row.text }}</span>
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
  /** Adds "x % du total" to the tooltip; only when the rows add up to a whole. */
  readonly share = input(false);
  readonly decimals = input(2);
  /** Several columns when the card is wide enough. */
  readonly split = input(false);
  readonly empty = input('Aucune donnée.');

  protected readonly scaled = computed(() => {
    const rows = this.ranked() ? [...this.rows()].sort((a, b) => b.value - a.value) : this.rows();
    const max = this.max() ?? Math.max(0, ...rows.map((r) => r.value));
    const total = rows.reduce((s, r) => s + r.value, 0);
    return rows.map((r) => {
      const text = display(r.value, this.format(), this.decimals());
      const hint = [r.hint, this.share() && total > 0 ? `${formatPercent(r.value / total)} du total` : '']
        .filter(Boolean)
        .join(' · ');
      return {
        ...r,
        text,
        width: percentOf(r.value, max),
        tip: `${r.label} : ${text}${hint ? ' — ' + hint : ''}`,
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
  /** 0..1: an alert threshold, drawn as a mark on the track and named in the tooltip. */
  threshold?: number;
}

@Component({
  selector: 'app-meter-list',
  imports: [IonIcon],
  template: `
    @if (rows().length === 0) {
      <p class="viz-empty">{{ empty() }}</p>
    } @else {
      <div class="viz-meters" [class.viz-meters--split]="split()" role="list">
        @for (row of view(); track row.key) {
          <div
            role="listitem"
            tabindex="0"
            [attr.data-tip]="row.tip"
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
                @if (row.detail) {
                  <span class="viz-meter__detail">{{ row.detail }}</span>
                }
                {{ row.text }}
              </span>
            </div>
            <div class="viz-meter__track">
              <div class="viz-meter__fill" [style.width.%]="row.width"></div>
              @if (row.threshold !== undefined) {
                <span class="viz-meter__threshold" [style.left.%]="row.threshold * 100"></span>
              }
            </div>
          </div>
        }
      </div>
    }
  `,
})
export class MeterListComponent {
  readonly rows = input.required<readonly MeterRow[]>();
  /** Two columns when the card is wide enough. */
  readonly split = input(false);
  readonly empty = input('Aucune donnée.');

  protected readonly view = computed(() =>
    this.rows().map((r) => {
      const severity = r.severity ?? 'normal';
      const text = formatPercent(r.ratio);
      const notes = [
        r.threshold !== undefined ? `seuil d’alerte ${formatPercent(r.threshold)}` : '',
        SEVERITY_TEXT[severity],
      ].filter(Boolean);
      return {
        ...r,
        severity,
        icon: SEVERITY_ICON[severity],
        text,
        width: percentOf(r.ratio, 1),
        tip: `${r.label} : ${text}${r.detail ? ' (' + r.detail + ')' : ''}${notes.length ? ' — ' + notes.join(' · ') : ''}`,
      };
    }),
  );
}

export interface PartRow {
  key: string;
  label: string;
  total: number;
  /** How much of the total is done. */
  part: number;
}

@Component({
  selector: 'app-part-list',
  template: `
    @if (rows().length === 0) {
      <p class="viz-empty">{{ empty() }}</p>
    } @else {
      <ul class="viz-legend" aria-hidden="true">
        <li><i class="viz-key"></i>{{ partLabel() }}</li>
        <li><i class="viz-key viz-key--rest"></i>{{ restLabel() }}</li>
      </ul>
      <div class="viz-bars" role="list">
        @for (row of scaled(); track row.key) {
          <div class="viz-bar-row" role="listitem" tabindex="0" [attr.data-tip]="row.tip" [attr.aria-label]="row.tip">
            <span class="viz-bar-row__label">{{ row.label }}</span>
            <span class="viz-bar-row__track">
              @if (row.part > 0) {
                <span class="viz-bar-row__fill" [class.is-inner]="row.rest > 0" [style.width.%]="row.partWidth"></span>
              }
              @if (row.rest > 0) {
                <span class="viz-bar-row__fill viz-bar-row__fill--rest" [style.width.%]="row.restWidth"></span>
              }
            </span>
            <span class="viz-bar-row__value">{{ row.total }}</span>
          </div>
        }
      </div>
    }
  `,
})
export class PartListComponent {
  readonly rows = input.required<readonly PartRow[]>();
  readonly partLabel = input.required<string>();
  readonly restLabel = input.required<string>();
  readonly empty = input('Aucune donnée.');

  protected readonly scaled = computed(() => {
    const max = Math.max(0, ...this.rows().map((r) => r.total));
    return this.rows().map((r) => {
      const rest = r.total - r.part;
      return {
        ...r,
        rest,
        partWidth: percentOf(r.part, max),
        restWidth: percentOf(rest, max),
        tip: `${r.label} : ${r.total} — ${r.part} ${this.partLabel().toLowerCase()}, ${rest} ${this.restLabel().toLowerCase()}`,
      };
    });
  });
}

export interface SplitPart {
  key: string;
  label: string;
  value: number;
  /** Colour role of the part, defined in theme/_viz.scss. */
  tone: 'series' | 'warning' | 'critical' | 'neutral';
}

@Component({
  selector: 'app-split-bar',
  template: `
    <div class="viz-split" aria-hidden="true">
      @for (p of view(); track p.key) {
        @if (p.value > 0) {
          <span [class]="'viz-split__part viz-tone--' + p.tone" [style.flex-grow]="p.value"></span>
        }
      }
    </div>
    <ul class="viz-split__legend">
      @for (p of view(); track p.key) {
        <li>
          <i [class]="'viz-key viz-tone--' + p.tone" aria-hidden="true"></i>
          <span>{{ p.label }}</span>
          <b>{{ p.value }}</b>
          <span class="viz-split__share">{{ p.share }}</span>
        </li>
      }
    </ul>
  `,
})
export class SplitBarComponent {
  readonly parts = input.required<readonly SplitPart[]>();

  protected readonly view = computed(() => {
    const total = this.parts().reduce((s, p) => s + p.value, 0);
    return this.parts().map((p) => ({ ...p, share: total > 0 ? formatPercent(p.value / total) : '' }));
  });
}

export interface ColumnRow {
  key: string;
  label: string;
  value: number;
  /** When set, the column is the whole and `value` the filled part. */
  total?: number;
  tip: string;
}

@Component({
  selector: 'app-column-chart',
  template: `
    <div class="viz-columns" role="list">
      @for (c of scaled(); track c.key) {
        <div class="viz-column" role="listitem" tabindex="0" [attr.data-tip]="c.tip" [attr.aria-label]="c.tip">
          <div class="viz-column__plot">
            @if (c.rest > 0) {
              <span class="viz-column__fill viz-column__fill--rest" [style.height.%]="c.restHeight"></span>
            }
            @if (c.value > 0) {
              <span class="viz-column__fill" [class.is-inner]="c.rest > 0" [style.height.%]="c.height"></span>
            }
          </div>
          <span class="viz-column__label">{{ c.label }}</span>
          <span class="viz-column__value"
            ><b [class.viz-zero]="c.value === 0">{{ c.value }}</b
            >{{ c.total !== undefined ? ' / ' + c.total : '' }}</span
          >
        </div>
      }
    </div>
  `,
})
export class ColumnChartComponent {
  readonly rows = input.required<readonly ColumnRow[]>();

  protected readonly scaled = computed(() => {
    const max = Math.max(0, ...this.rows().map((r) => r.total ?? r.value));
    return this.rows().map((r) => {
      const rest = (r.total ?? r.value) - r.value;
      return { ...r, rest, height: percentOf(r.value, max), restHeight: percentOf(rest, max) };
    });
  });
}

export const VIZ = [
  StatTileComponent,
  BarListComponent,
  MeterListComponent,
  PartListComponent,
  SplitBarComponent,
  ColumnChartComponent,
] as const;

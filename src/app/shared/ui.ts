import { Component, computed, input } from '@angular/core';

import { formatDate } from './format';

/** Small presentational pieces shared by the pages (styles: theme/_pages.scss). */

const TINTS = 4;

/** First letters of the first two words; camel-case names count as two (`AgriSense` → `AS`). */
export function initialsOf(name: string): string {
  const words = name
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .split(/[\s\-_.@]+/)
    .filter(Boolean);
  const letters = words.length > 1 ? words[0].charAt(0) + words[1].charAt(0) : (words[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

function tintOf(name: string): number {
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.codePointAt(0)!) % 9973;
  return hash % TINTS;
}

/**
 * Initials of a person (round) or a team (square). Decorative: the name is
 * always written next to it, so the letters are drawn by CSS and hidden from
 * screen readers.
 */
@Component({
  selector: 'app-avatar',
  template: '',
  host: {
    class: 'initials',
    'aria-hidden': 'true',
    '[class.initials--team]': 'team()',
    '[attr.data-tint]': 'tint()',
    '[attr.data-initials]': 'initials()',
  },
})
export class AvatarComponent {
  readonly name = input.required<string>();
  readonly team = input(false);
  protected readonly initials = computed(() => initialsOf(this.name()));
  protected readonly tint = computed(() => tintOf(this.name()));
}

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const month = new Intl.DateTimeFormat('fr-FR', { month: 'short' });

/** Calendar-like tile: weekday, day number, month. */
@Component({
  selector: 'app-date-tile',
  template: `<small>{{ weekday() }}</small
    ><b>{{ date().getDate() }}</b
    ><small>{{ month() }}</small>`,
  host: { class: 'date-tile' },
})
export class DateTileComponent {
  readonly date = input.required<Date>();
  protected readonly weekday = computed(() => weekday.format(this.date()));
  protected readonly month = computed(() => month.format(this.date()));
}

/** Start time over end time, the first column of every day list. */
@Component({
  selector: 'app-time-tile',
  template: `<b>{{ from() }}</b
    ><small><span class="sr-only">à </span>{{ to() }}</small>`,
  host: { class: 'time-tile', '[class.time-tile--on]': 'on()' },
})
export class TimeTileComponent {
  readonly start = input.required<Date>();
  readonly end = input.required<Date>();
  /** Marks a taken slot. */
  readonly on = input(false);
  protected readonly from = computed(() => formatDate(this.start(), 'time'));
  protected readonly to = computed(() => formatDate(this.end(), 'time'));
}

export type StatTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface Stat {
  label: string;
  value: number | string;
  tone?: StatTone;
}

/** One line of counts above a list. Tones mark a state and never replace the label. */
@Component({
  selector: 'app-stats',
  template: `
    @for (s of items(); track $index) {
      <div class="stats__item" [attr.data-tone]="s.tone ?? 'neutral'">
        <strong>{{ s.value }}</strong> <span>{{ s.label }}</span>
      </div>
    }
  `,
  host: { class: 'stats' },
})
export class StatsComponent {
  readonly items = input.required<readonly Stat[]>();
}

export const UI = [AvatarComponent, DateTileComponent, TimeTileComponent, StatsComponent] as const;

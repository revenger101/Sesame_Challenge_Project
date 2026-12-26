/** Formatting helpers (fr-FR) shared by pipes, exports and notifications. */

const dateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const weekdayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const dayShortFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });
const shortFmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** `dayShort`: « sam. 2 », under a time in a list. */
export type DateFormat = 'date' | 'day' | 'dayShort' | 'time' | 'datetime' | 'short' | 'range';

export function formatDate(value: Date | null | undefined, format: DateFormat = 'datetime', end?: Date | null): string {
  if (!value) return '—';
  switch (format) {
    case 'date':
      return dateFmt.format(value);
    case 'day':
      return capitalize(dayFmt.format(value));
    case 'dayShort':
      return dayShortFmt.format(value);
    case 'time':
      return timeFmt.format(value);
    case 'short':
      return shortFmt.format(value);
    case 'datetime':
      return `${dateFmt.format(value)} · ${timeFmt.format(value)}`;
    case 'range':
      return `${dateFmt.format(value)} · ${timeFmt.format(value)}${end ? ` – ${timeFmt.format(end)}` : ''}`;
  }
}

/** « aujourd’hui à 14:00 », « demain à 09:00 », « lundi 14 décembre à 09:00 ». */
export function relativeDay(date: Date, now: Date): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(now)) / 86_400_000);
  const day = days === 0 ? 'aujourd’hui' : days === 1 ? 'demain' : dayFmt.format(date);
  return `${capitalize(day)} à ${timeFmt.format(date)}`;
}

/** Days between two dates, counted in calendar days (0 = same day). */
export function daysBetween(date: Date, now: Date): number {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((midnight(date) - midnight(now)) / 86_400_000);
}

/** Short badge for an activity: « En cours », « Aujourd’hui », « Demain », « Dans 7 j », or null once over. */
export function countdown(start: Date, end: Date | null, now: Date): string | null {
  const t = now.getTime();
  if ((end ?? start).getTime() <= t) return null;
  if (start.getTime() <= t) return 'En cours';
  const days = daysBetween(start, now);
  return days === 0 ? 'Aujourd’hui' : days === 1 ? 'Demain' : `Dans ${days} j`;
}

/** « jeudi 31 décembre », for the middle of a sentence. */
export function lowerDay(date: Date): string {
  return dayFmt.format(date);
}

/** « sam. 2 » : the weekday and day number of the time column in the lists. */
export function shortDay(date: Date): string {
  return weekdayFmt.format(date).replace('.', '') + '. ' + date.getDate();
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const numberFmt = (decimals: number) =>
  new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: decimals });

export function formatGrade(value: number | null | undefined, decimals = 2): string {
  return value === null || value === undefined ? '—' : numberFmt(decimals).format(value);
}

export function formatPercent(ratio: number | null | undefined, decimals = 0): string {
  return ratio === null || ratio === undefined ? '—' : `${numberFmt(decimals).format(ratio * 100)} %`;
}

/** Value for `<input type="datetime-local">` in local time. */
export function toLocalInput(date: Date | null | undefined): string {
  if (!date) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Groups items by local day, days in chronological order. */
export function groupByDay<T>(items: readonly T[], dateOf: (item: T) => Date): { day: Date; items: T[] }[] {
  const map = new Map<string, { day: Date; items: T[] }>();
  for (const item of [...items].sort((a, b) => dateOf(a).getTime() - dateOf(b).getTime())) {
    const d = dateOf(item);
    const key = dayKey(d);
    if (!map.has(key)) map.set(key, { day: new Date(d.getFullYear(), d.getMonth(), d.getDate()), items: [] });
    map.get(key)!.items.push(item);
  }
  return [...map.values()];
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

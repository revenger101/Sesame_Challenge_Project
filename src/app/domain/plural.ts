/**
 * French count with its noun: `1 étudiant`, `6 étudiants`, `0 créneau`.
 * French uses the singular for 0 and 1. The plural is derived for a single
 * regular noun (`-s`, `-eau` → `-eaux`); pass it for anything longer.
 */
export function counted(n: number, singular: string, plural?: string): string {
  return `${n} ${pluralOf(n, singular, plural)}`;
}

/** The noun alone, agreed with `n`. */
export function pluralOf(n: number, singular: string, plural?: string): string {
  if (Math.abs(n) < 2) return singular;
  if (plural !== undefined) return plural;
  if (/[sxz]$/.test(singular)) return singular;
  return singular + (/eau$/.test(singular) ? 'x' : 's');
}

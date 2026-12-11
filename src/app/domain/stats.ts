export function sum(values: readonly number[]): number {
  return values.reduce((s, v) => s + v, 0);
}

export function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : sum(values) / values.length;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Rounds half away from zero at `decimals`, robust to binary noise
 * (15.565 → 15.57, where Math.round(15.565 * 100) / 100 gives 15.56).
 */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const clean = Number(value.toFixed(10));
  const sign = clean < 0 ? -1 : 1;
  const [m, e] = Math.abs(clean).toExponential().split('e');
  const shifted = Math.round(Number(`${m}e${Number(e) + decimals}`));
  const [m2, e2] = shifted.toExponential().split('e');
  return sign * Number(`${m2}e${Number(e2) - decimals}`);
}

export function ratio(part: number, total: number): number | null {
  return total > 0 ? part / total : null;
}

export function countBy<T>(items: readonly T[], key: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    const k = key(item);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export interface Bucket {
  label: string;
  from: number;
  to: number;
  count: number;
}

/** Histogram over [from, to) buckets; the last bucket includes its upper bound. */
export function histogram(values: readonly number[], edges: readonly number[]): Bucket[] {
  const buckets: Bucket[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const from = edges[i];
    const to = edges[i + 1];
    const last = i === edges.length - 2;
    buckets.push({
      label: `${from}–${to}`,
      from,
      to,
      count: values.filter((v) => v >= from && (last ? v <= to : v < to)).length,
    });
  }
  return buckets;
}

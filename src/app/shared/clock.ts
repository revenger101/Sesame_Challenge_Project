import { DestroyRef, inject, signal, type Signal } from '@angular/core';

/**
 * Current time as a signal, refreshed every `intervalMs` while the component
 * lives (deadlines, "past" slots, overdue evaluations). Injection context only.
 */
export function clock(intervalMs = 60_000): Signal<Date> {
  const now = signal(new Date());
  const id = setInterval(() => now.set(new Date()), intervalMs);
  inject(DestroyRef).onDestroy(() => clearInterval(id));
  return now.asReadonly();
}

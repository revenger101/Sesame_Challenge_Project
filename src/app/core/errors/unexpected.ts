/**
 * Errors that were caught and shown to the person as a message, but that the app
 * did not foresee. A plain function rather than a service, so that the texts of
 * core/i18n can call it without knowing about Angular or Firestore.
 */
let listener: ((err: unknown) => void) | null = null;

export function onUnexpectedError(fn: (err: unknown) => void): void {
  listener = fn;
}

export function unexpectedError(err: unknown): void {
  console.error(err);
  listener?.(err);
}

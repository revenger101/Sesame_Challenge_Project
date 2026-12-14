/** Replaced at build time by the deploy workflow (`ng build --define`). */
declare const BUILD_ID: string | undefined;

/** Short commit id of the deployed build, "local" otherwise. */
export const APP_VERSION = typeof BUILD_ID === 'undefined' ? 'local' : BUILD_ID;

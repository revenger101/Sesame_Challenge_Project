import type { AppEnvironment } from './environment.model';

/**
 * Shared development project `challenge-dev` (demos with fake data).
 * Build with `ng build --configuration dev`.
 * TODO(firebase setup): paste the web app config of challenge-dev.
 */
export const environment: AppEnvironment = {
  production: false,
  useEmulators: false,
  emulatorHost: '',
  firebase: {
    apiKey: 'REPLACE_ME',
    authDomain: 'challenge-dev.firebaseapp.com',
    projectId: 'challenge-dev',
    storageBucket: 'challenge-dev.firebasestorage.app',
    messagingSenderId: 'REPLACE_ME',
    appId: 'REPLACE_ME',
  },
  vapidKey: '',
  institutionalDomain: 'sesame.com.tn',
};

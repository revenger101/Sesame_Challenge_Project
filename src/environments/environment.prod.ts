import type { AppEnvironment } from './environment.model';

/**
 * Production project `challenge-prod`.
 * TODO(firebase setup): paste the web app config from
 * Firebase console › Project settings › Your apps, and the Web Push key from
 * Cloud Messaging › Web configuration.
 */
export const environment: AppEnvironment = {
  production: true,
  useEmulators: false,
  emulatorHost: '',
  firebase: {
    apiKey: 'REPLACE_ME',
    authDomain: 'challenge-prod.firebaseapp.com',
    projectId: 'challenge-prod',
    storageBucket: 'challenge-prod.firebasestorage.app',
    messagingSenderId: 'REPLACE_ME',
    appId: 'REPLACE_ME',
  },
  vapidKey: '',
  institutionalDomain: 'sesame.com.tn',
};

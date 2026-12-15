import type { AppEnvironment } from './environment.model';

/**
 * Local development: everything runs against the Firebase Emulator Suite
 * (`npm run emulators`, then `npm run seed`). The `demo-` project id needs no
 * real Firebase project and no credentials.
 */
export const environment: AppEnvironment = {
  production: false,
  useEmulators: true,
  emulatorHost: '127.0.0.1',
  firebase: {
    apiKey: 'demo-api-key',
    authDomain: 'demo-challenge.firebaseapp.com',
    projectId: 'demo-challenge',
    storageBucket: 'demo-challenge.appspot.com',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000',
  },
  vapidKey: '',
  // The Android app is connected to production only.
  androidApkUrl: '',
  institutionalDomain: 'sesame.com.tn',
};

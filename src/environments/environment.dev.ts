import type { AppEnvironment } from './environment.model';

/**
 * Shared development project `sesame-challenge-dev` (demos with fake data).
 * Build with `ng build --configuration dev`.
 * The web config is public by design: access is enforced by firestore.rules.
 * TODO(firebase setup): Web Push key from Cloud Messaging › Web configuration.
 */
export const environment: AppEnvironment = {
  production: false,
  useEmulators: false,
  emulatorHost: '',
  firebase: {
    apiKey: 'AIzaSyDzYA82bBHuSjTbBaOQSFPfkTvd26dARcI',
    authDomain: 'sesame-challenge-dev.firebaseapp.com',
    projectId: 'sesame-challenge-dev',
    storageBucket: 'sesame-challenge-dev.firebasestorage.app',
    messagingSenderId: '132808716722',
    appId: '1:132808716722:web:ad6c415f7d1c8c4877b4ab',
  },
  vapidKey: '',
  // The Android app is connected to production only.
  androidApkUrl: '',
  institutionalDomain: 'sesame.com.tn',
};

import type { AppEnvironment } from './environment.model';

/**
 * Production project `sesame-challenge-prod`.
 * The web config is public by design: access is enforced by firestore.rules.
 * TODO(firebase setup): Web Push key from Cloud Messaging › Web configuration.
 */
export const environment: AppEnvironment = {
  production: true,
  useEmulators: false,
  emulatorHost: '',
  firebase: {
    apiKey: 'AIzaSyDhN6I1gbjGhvIFF5UGUtkNfmD2vlZtNaE',
    authDomain: 'sesame-challenge-prod.firebaseapp.com',
    projectId: 'sesame-challenge-prod',
    storageBucket: 'sesame-challenge-prod.firebasestorage.app',
    messagingSenderId: '600007810178',
    appId: '1:600007810178:web:c0c67350bdeedceb44a89b',
  },
  vapidKey: 'BHk9L_1np45_S9u1EugrdX1SfJKMBWIRt6IRd0KtVswaZjCFD_iHhvex3O97fzI_BdCRNCut3TqOhnpDxFTp8tg',
  institutionalDomain: 'sesame.com.tn',
};

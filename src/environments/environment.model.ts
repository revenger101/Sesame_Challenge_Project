export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface AppEnvironment {
  production: boolean;
  /** Connect Auth and Firestore to the local emulators. */
  useEmulators: boolean;
  emulatorHost: string;
  /** Web app config from the Firebase console (not secret). */
  firebase: FirebaseWebConfig;
  /** Web Push certificate (VAPID) key for FCM on the PWA; empty disables web push. */
  vapidKey: string;
  /** Download link of the signed Android app (always the newest version); empty hides it. */
  androidApkUrl: string;
  /** Shown as a hint on the sign-up screen. */
  institutionalDomain: string;
}

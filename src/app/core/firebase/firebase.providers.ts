import { InjectionToken, makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

import type { AppEnvironment } from '../../../environments/environment.model';

export const FIREBASE_APP = new InjectionToken<FirebaseApp>('FIREBASE_APP');
export const AUTH = new InjectionToken<Auth>('AUTH');
export const FIRESTORE = new InjectionToken<Firestore>('FIRESTORE');
export const APP_ENV = new InjectionToken<AppEnvironment>('APP_ENV');

/**
 * Firebase is initialised once at bootstrap.
 *  - Auth: not getAuth(), which also loads Google's popup sign-in scripts (useless
 *    with e-mail and password) and can hang in a WebView. Same storage, so nobody
 *    is signed out; localStorage is the fallback when IndexedDB is blocked.
 *  - Firestore: persistent offline cache, so the grading form keeps working on
 *    poor jury-room wifi and syncs later; multi-tab safe for the PWA.
 */
export function provideFirebase(env: AppEnvironment): EnvironmentProviders {
  const app = initializeApp(env.firebase);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  auth.languageCode = 'fr';
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });

  if (env.useEmulators) {
    connectAuthEmulator(auth, `http://${env.emulatorHost}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, env.emulatorHost, 8080);
  }

  return makeEnvironmentProviders([
    { provide: APP_ENV, useValue: env },
    { provide: FIREBASE_APP, useValue: app },
    { provide: AUTH, useValue: auth },
    { provide: FIRESTORE, useValue: db },
  ]);
}

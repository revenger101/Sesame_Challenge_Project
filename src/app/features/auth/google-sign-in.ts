import { Capacitor } from '@capacitor/core';
import { _getInstance, type PopupRedirectResolverInternal } from '@firebase/auth/internal';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  type Auth,
  type UserCredential,
} from 'firebase/auth';

import { AppError } from '../../core/i18n/fr';
import { isMissingGoogleServices } from '../../domain/error-report';

/** The person closed the Google window, or clicked twice: nothing to report. */
const GIVEN_UP = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
  'SIGN_IN_CANCELED', // Android
]);

export function isGivenUp(err: unknown): boolean {
  return GIVEN_UP.has((err as { code?: string } | null)?.code ?? '');
}

/**
 * Signs in with the Google window of Firebase. The resolver is passed here and
 * not to initializeAuth(): its scripts would otherwise be loaded at each start
 * of the app, signed in or not, and delay it on a poor network.
 */
export function signInWithGoogle(auth: Auth, loginHint?: string | null): Promise<UserCredential> {
  if (Capacitor.isNativePlatform()) return signInWithPhoneAccount(auth);
  const provider = new GoogleAuthProvider();
  // Always ask which account: many people have a personal one beside the SESAME one.
  // Not limited to the SESAME domain (parameter "hd"): experts come with other addresses.
  provider.setCustomParameters({ prompt: 'select_account', ...(loginHint ? { login_hint: loginHint } : {}) });
  return signInWithPopup(auth, provider, browserPopupRedirectResolver);
}

/**
 * Android app: Google refuses its web page inside an app, so Android itself shows the
 * Google accounts of the phone. Firebase then receives the same proof of identity.
 */
async function signInWithPhoneAccount(auth: Auth): Promise<UserCredential> {
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
  const { credential } = await FirebaseAuthentication.signInWithGoogle().catch((err: unknown) => {
    if (!isMissingGoogleServices(err)) throw err;
    throw new AppError(
      'La connexion avec Google n’est pas disponible sur ce téléphone : il n’a pas les services Google (Huawei, HarmonyOS…). Utilisez un mot de passe.',
    );
  });
  return signInWithCredential(auth, GoogleAuthProvider.credential(credential?.idToken));
}

/**
 * Safari and phones refuse a window that opens too long after the tap: the
 * scripts have to be there before. Firebase does the same when the resolver is
 * given to initializeAuth(). A failure is not serious: the tap tries again.
 */
export async function prepareGoogleSignIn(auth: Auth): Promise<void> {
  if (Capacitor.isNativePlatform()) return;
  try {
    const resolver = _getInstance<PopupRedirectResolverInternal>(browserPopupRedirectResolver);
    if (resolver._shouldInitProactively) await resolver._initialize(auth as never);
  } catch {
    // Offline, or Google blocked by the browser: e-mail and password still work.
  }
}

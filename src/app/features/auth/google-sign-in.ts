import { _getInstance, type PopupRedirectResolverInternal } from '@firebase/auth/internal';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  type Auth,
  type UserCredential,
} from 'firebase/auth';

/** The person closed the Google window, or clicked twice: nothing to report. */
const GIVEN_UP = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']);

export function isGivenUp(err: unknown): boolean {
  return GIVEN_UP.has((err as { code?: string } | null)?.code ?? '');
}

/**
 * Signs in with the Google window of Firebase. The resolver is passed here and
 * not to initializeAuth(): its scripts would otherwise be loaded at each start
 * of the app, signed in or not, and delay it on a poor network.
 */
export function signInWithGoogle(auth: Auth, loginHint?: string | null): Promise<UserCredential> {
  const provider = new GoogleAuthProvider();
  // Always ask which account: many people have a personal one beside the SESAME one.
  // Not limited to the SESAME domain (parameter "hd"): experts come with other addresses.
  provider.setCustomParameters({ prompt: 'select_account', ...(loginHint ? { login_hint: loginHint } : {}) });
  return signInWithPopup(auth, provider, browserPopupRedirectResolver);
}

/**
 * Safari and phones refuse a window that opens too long after the tap: the
 * scripts have to be there before. Firebase does the same when the resolver is
 * given to initializeAuth(). A failure is not serious: the tap tries again.
 */
export async function prepareGoogleSignIn(auth: Auth): Promise<void> {
  try {
    const resolver = _getInstance<PopupRedirectResolverInternal>(browserPopupRedirectResolver);
    if (resolver._shouldInitProactively) await resolver._initialize(auth as never);
  } catch {
    // Offline, or Google blocked by the browser: e-mail and password still work.
  }
}

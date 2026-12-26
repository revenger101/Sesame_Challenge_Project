import { inject } from '@angular/core';
import { Router, type CanActivateFn, type CanMatchFn } from '@angular/router';

import type { AppRole } from '../../domain/models';

import { SessionService, type SessionStatus } from './session.service';

const REDIRECTS: Record<Exclude<SessionStatus, 'ready' | 'loading'>, string> = {
  signedOut: '/auth/login',
  unverified: '/auth/verify',
  notAllowed: '/auth/not-allowed',
  noEdition: '/auth/not-allowed',
};

/** Signed in, verified, and present in the edition roster (or admin). */
export const authGuard: CanActivateFn = async () => {
  const session = inject(SessionService);
  const router = inject(Router);
  const status = await session.whenResolved();
  return status === 'ready' ? true : router.parseUrl(REDIRECTS[status as keyof typeof REDIRECTS]);
};

/** Auth screens are skipped once the session is ready. */
export const guestGuard: CanActivateFn = async () => {
  const session = inject(SessionService);
  const router = inject(Router);
  const status = await session.whenResolved();
  return status === 'ready' ? router.parseUrl('/app/home') : true;
};

/** Restricts a route to some roles; others are sent home. */
export function roleGuard(...roles: AppRole[]): CanActivateFn {
  return async () => {
    const session = inject(SessionService);
    const router = inject(Router);
    await session.whenResolved();
    return session.hasRole(...roles) ? true : router.parseUrl('/app/home');
  };
}

/**
 * Accueil of the coordination is Pilotage: one start screen with what to deal
 * with first, then the numbers.
 */
export const staffHomeGuard: CanActivateFn = async () => {
  const session = inject(SessionService);
  const router = inject(Router);
  await session.whenResolved();
  return session.isStaff() ? router.parseUrl('/app/admin/dashboard') : true;
};

/** Picks one of several routes sharing a path, by role (e.g. `slots` for students or experts). */
export function roleMatch(...roles: AppRole[]): CanMatchFn {
  return async () => {
    const session = inject(SessionService);
    await session.whenResolved();
    return session.hasRole(...roles);
  };
}

export const STAFF: AppRole[] = ['admin', 'coordinator'];

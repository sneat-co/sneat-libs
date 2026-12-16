import { InjectionToken, Provider, inject } from '@angular/core';
import { CanActivateFn, Router, RouterStateSnapshot } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { AuthStatuses, SneatAuthStateService } from './sneat-auth-state-service';

export const DEFAULT_AUTH_LOGIN_PATH = '/login';

/**
 * Normalizes a configured login route path (e.g. `app/login/` -> `/app/login`).
 * Rejects empty, root (`/`), protocol-relative (`//`), query, or fragment values
 * and falls back to `/login`.
 */
export function normalizeAuthLoginPath(
  path: string | null | undefined,
): string {
  const trimmed = (path ?? '').trim();
  if (!trimmed || trimmed.includes('?') || trimmed.includes('#')) {
    return DEFAULT_AUTH_LOGIN_PATH;
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (withLeading.startsWith('//')) {
    return DEFAULT_AUTH_LOGIN_PATH;
  }
  let end = withLeading.length;
  while (end > 0 && withLeading.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  const stripped = withLeading.slice(0, end);
  return stripped || DEFAULT_AUTH_LOGIN_PATH;
}

/**
 * Canonical login route path for the current app (default: `/login`).
 * Apps that mount their login screen under a prefix (e.g. `/app/login`) provide
 * `provideAuthLoginPath('/app/login')`.
 */
export const AUTH_LOGIN_PATH = new InjectionToken<string>('AUTH_LOGIN_PATH', {
  providedIn: 'root',
  factory: () => DEFAULT_AUTH_LOGIN_PATH,
});

export function provideAuthLoginPath(loginPath: string): Provider {
  return {
    provide: AUTH_LOGIN_PATH,
    useValue: normalizeAuthLoginPath(loginPath),
  };
}

/**
 * Redirect target for an unauthenticated visitor: `<loginPath>`, or
 * `<loginPath>#<path>` for a non-root path so the login page can send them back
 * to it after signing in. Matches the URL shape the fleet's
 * `@angular/fire/auth-guard`-based `redirectToLoginIfNotSignedIn` pipe always
 * produced — that pipe was removed in 0.27.0 together with `@angular/fire`.
 */
export function loginRedirectPath(
  path: string,
  loginPath = DEFAULT_AUTH_LOGIN_PATH,
): string {
  const target = normalizeAuthLoginPath(loginPath);
  return path && path !== '/' ? `${target}#${path}` : target;
}

/**
 * Route guard that redirects a legacy login alias (e.g. `/login`) to the
 * canonical login route (e.g. `/app/login`) while preserving both query
 * parameters (`?returnTo=`, `?switch=1`, `?lang=`, `?reason=`) and `#hash`
 * fragments.
 */
export function createLoginRedirectGuard(targetPath: string): CanActivateFn {
  const normalized = normalizeAuthLoginPath(targetPath);
  return (_route, state: RouterStateSnapshot) => {
    const router = inject(Router);
    const current = router.parseUrl(state.url);
    const target = router.parseUrl(normalized);
    target.queryParams = { ...current.queryParams };
    target.fragment = current.fragment;
    return target;
  };
}

/**
 * Functional route guard — the `@angular/fire`-free replacement for the
 * fleet's one uniform pattern. Before 0.27.0 a protected route read:
 *
 *   import { AuthGuard } from '@angular/fire/auth-guard';
 *   import { redirectToLoginIfNotSignedIn } from '@sneat/auth-core';
 *   {
 *     canActivate: [AuthGuard],
 *     data: { authGuardPipe: () => redirectToLoginIfNotSignedIn },
 *   }
 *
 * Since 0.27.0 — where both `AuthGuard` and `redirectToLoginIfNotSignedIn`
 * are gone — it reads simply:
 *
 *   import { sneatAuthGuard } from '@sneat/auth-core';
 *   { canActivate: [sneatAuthGuard] }
 *
 * Admits a signed-in visitor; redirects everyone else to `AUTH_LOGIN_PATH`
 * (default `/login`, preserving the attempted path as a hash fragment). Driven
 * entirely by Sneat's own `SneatAuthStateService` — no `@angular/fire`
 * `Auth`/`AuthPipe` involved.
 *
 * The attempted path comes from `RouterStateSnapshot.url`, which is already
 * router-relative, so this needs none of the `<base href>` stripping the old
 * `location.pathname`-based pipe did.
 *
 * Waits out the initial `'authenticating'` status (Firebase hasn't resolved
 * the session yet) before deciding, exactly like the old
 * `user(auth).pipe(take(1), redirectToLoginIfNotSignedIn)` composition did.
 */
export const sneatAuthGuard: CanActivateFn = async (
  _route,
  state: RouterStateSnapshot,
) => {
  const authState = inject(SneatAuthStateService);
  const router = inject(Router);
  const loginPath = inject(AUTH_LOGIN_PATH);
  const status = await firstValueFrom(
    authState.authStatus.pipe(
      filter((s) => s !== AuthStatuses.authenticating),
    ),
  );
  if (status === AuthStatuses.authenticated) {
    return true;
  }
  return router.parseUrl(loginRedirectPath(state.url, loginPath));
};

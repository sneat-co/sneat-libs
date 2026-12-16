import { InjectionToken, Provider } from '@angular/core';
import { normalizeAuthLoginPath } from '@sneat/auth-core';
import { IUserRecord } from '@sneat/auth-models';
import { safeAuthReturnPath } from './safe-auth-return-path';

export interface AuthUiCopyConfig {
  /** Whether to show "Sign in with your Sneat account." above the form. Default: true. */
  readonly showSneatAccountLead?: boolean;
  /**
   * Support email shown in the login page footer.
   * - `undefined`: defaults to `help@sneat.app` (Sneat default).
   * - `null`: omits the support footer completely.
   * - `string`: renders that email address.
   */
  readonly supportEmail?: string | null;
}

/** App-level configuration for shared `@sneat/auth-ui` pages (login, email-link, SSO). */
export interface AuthUiConfig {
  /**
   * Fallback destination after authentication when no explicit `#hash`,
   * `?returnTo=`, or stored redirect intent is present.
   * When omitted, each page preserves its existing Sneat default
   * (LoginPage: active space / family space / `/`; Email-link & SSO: `/`).
   */
  readonly postAuthFallback?: (userRecord?: IUserRecord) => string;
  /**
   * When true, an already-authenticated, account-ready visitor arriving at
   * `/login` (without `?switch=1`) skips the account-choice card and continues
   * straight to the resolved destination. Default: false.
   */
  readonly autoContinueExistingSession?: boolean;
  /** Back button destination on `/login`. Default: `/`. */
  readonly backHref?: string;
  /**
   * How the `/login` back control navigates:
   * - `'spa'` (default): Ionic `<ion-back-button [defaultHref]="backHref" />`.
   * - `'document'`: native `<ion-button [href]="backHref">` (full document navigation,
   *   e.g. returning to a static Astro marketing site at `/` without hitting Angular's root).
   */
  readonly backMode?: 'spa' | 'document';
  readonly copy?: AuthUiCopyConfig;
}

export const AUTH_UI_CONFIG = new InjectionToken<AuthUiConfig>(
  'AUTH_UI_CONFIG',
  { providedIn: 'root', factory: () => ({}) },
);

export function provideAuthUiConfig(config: AuthUiConfig): Provider {
  return { provide: AUTH_UI_CONFIG, useValue: config };
}

/**
 * Auth entry and callback paths that must never be used as post-auth
 * continuation targets (prevents redirect loops). Intentionally permits
 * `/sso/setup` so company SSO onboarding continuations keep working.
 */
const AUTH_ENTRY_RETURN_PATH =
  /^\/(?:login|app\/login|signed-out|sign-in-from-email-link|sso|sso\/callback)\/?$/i;

export function isAuthEntryReturnPath(
  path: string,
  customLoginPath?: string,
): boolean {
  const pathname = path.split(/[?#]/, 1)[0];
  if (AUTH_ENTRY_RETURN_PATH.test(pathname)) {
    return true;
  }
  if (customLoginPath) {
    const normalizedCustom = normalizeAuthLoginPath(customLoginPath);
    let end = pathname.length;
    while (end > 0 && pathname.charCodeAt(end - 1) === 47) {
      end -= 1;
    }
    const normalizedPath = pathname.slice(0, end) || '/';
    if (normalizedPath.toLowerCase() === normalizedCustom.toLowerCase()) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a continuation target with `safeAuthReturnPath` and rejects
 * auth entry/callback paths that would cause redirect loops.
 */
export function sanitizePostAuthTarget(
  value: string | null | undefined,
  customLoginPath?: string,
): string | undefined {
  const safe = safeAuthReturnPath(value);
  if (!safe || isAuthEntryReturnPath(safe, customLoginPath)) return undefined;
  return safe;
}

export interface ResolvePostAuthTargetOptions {
  readonly explicitReturnTo?: string | null;
  readonly config?: AuthUiConfig;
  readonly loginPath?: string;
  readonly userRecord?: IUserRecord;
  readonly defaultFallback: (userRecord?: IUserRecord) => string;
}

/**
 * Resolves the post-authentication destination with consistent precedence:
 * explicit safe target -> `config.postAuthFallback` -> caller's default fallback.
 */
export function resolvePostAuthTarget(
  options: ResolvePostAuthTargetOptions,
): string {
  const explicit = sanitizePostAuthTarget(
    options.explicitReturnTo,
    options.loginPath,
  );
  if (explicit) return explicit;
  if (options.config?.postAuthFallback) {
    return (
      sanitizePostAuthTarget(
        options.config.postAuthFallback(options.userRecord),
        options.loginPath,
      ) ?? '/'
    );
  }
  return options.defaultFallback(options.userRecord);
}

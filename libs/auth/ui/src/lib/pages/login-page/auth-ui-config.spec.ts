import {
  basicAuthRoutes,
  authRoutes,
  createLoginRedirectRoute,
  emailLinkAuthRoute,
  loginAuthRoute,
} from '../sneat-auth-routing.module';
import {
  isAuthEntryReturnPath,
  provideAuthUiConfig,
  resolvePostAuthTarget,
  sanitizePostAuthTarget,
} from './auth-ui-config';

describe('auth-ui-config', () => {
  it('rejects auth entry and callback paths while preserving /sso/setup', () => {
    for (const blocked of [
      '/login',
      '/login/',
      '/login?switch=1',
      '/app/login',
      '/app/login?returnTo=%2Fapp',
      '/signed-out',
      '/sign-in-from-email-link',
      '/sso',
      '/sso/callback',
      '/sso/callback?code=abc',
    ]) {
      expect(isAuthEntryReturnPath(blocked)).toBe(true);
      expect(sanitizePostAuthTarget(blocked)).toBeUndefined();
    }

    expect(isAuthEntryReturnPath('/sso/setup')).toBe(false);
    expect(sanitizePostAuthTarget('/sso/setup?space=acme')).toBe(
      '/sso/setup?space=acme',
    );
  });

  it('preserves invitation query params (invite, pin, src) while blocking credentials and code', () => {
    expect(
      sanitizePostAuthTarget('/app/groups/g1/join?invite=inv1&pin=1234&src=copy'),
    ).toBe('/app/groups/g1/join?invite=inv1&pin=1234&src=copy');
    expect(
      sanitizePostAuthTarget('/app/vouchers/claim?invite=inv2&pin=5678'),
    ).toBe('/app/vouchers/claim?invite=inv2&pin=5678');

    expect(
      sanitizePostAuthTarget('/app/vouchers/claim?code=GIFT123'),
    ).toBeUndefined();
    expect(
      sanitizePostAuthTarget('/app?token=secret'),
    ).toBeUndefined();
  });

  it('resolves destination in precedence: explicit target -> config fallback -> default fallback', () => {
    const config = { postAuthFallback: () => '/app' };
    expect(
      resolvePostAuthTarget({
        explicitReturnTo: '/app/groups/g1',
        config,
        defaultFallback: () => '/space/family/f1',
      }),
    ).toBe('/app/groups/g1');

    expect(
      resolvePostAuthTarget({
        explicitReturnTo: '/app/login',
        config,
        defaultFallback: () => '/space/family/f1',
      }),
    ).toBe('/app');

    expect(
      resolvePostAuthTarget({
        explicitReturnTo: undefined,
        config: {},
        defaultFallback: () => '/space/family/f1',
      }),
    ).toBe('/space/family/f1');

    expect(provideAuthUiConfig(config)).toBeTruthy();
  });

  it('exports basicAuthRoutes without SSO or space routes while authRoutes keeps them', () => {
    const basicPaths = basicAuthRoutes.map((r) => r.path);
    expect(basicPaths).toEqual(['login', 'sign-in-from-email-link']);
    expect(basicPaths.some((p) => p?.includes('space') || p?.includes('sso'))).toBe(
      false,
    );
    expect(authRoutes.some((r) => r.path === 'login')).toBe(true);
    expect(authRoutes.some((r) => r.path === 'sso/setup')).toBe(true);
    expect(loginAuthRoute.path).toBe('login');
    expect(emailLinkAuthRoute.path).toBe('sign-in-from-email-link');
    const redirectRoute = createLoginRedirectRoute('/login', '/app/login');
    expect(redirectRoute.path).toBe('login');
    expect(redirectRoute.canActivate?.length).toBe(1);
  });

  it('rejects a custom configured loginPath as a post-auth return target', () => {
    expect(isAuthEntryReturnPath('/custom/sign-in', '/custom/sign-in')).toBe(
      true,
    );
    expect(
      sanitizePostAuthTarget('/custom/sign-in?switch=1', '/custom/sign-in'),
    ).toBeUndefined();
    expect(
      resolvePostAuthTarget({
        explicitReturnTo: '/custom/sign-in',
        loginPath: '/custom/sign-in',
        config: { postAuthFallback: () => '/app' },
        defaultFallback: () => '/',
      }),
    ).toBe('/app');
  });
});

import { TestBed } from '@angular/core/testing';
import {
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createLoginRedirectGuard,
  loginRedirectPath,
  normalizeAuthLoginPath,
  provideAuthLoginPath,
  sneatAuthGuard,
} from './redirect-to-login.guard';
import { AuthStatus, SneatAuthStateService } from './sneat-auth-state-service';

describe('normalizeAuthLoginPath', () => {
  it('normalizes valid paths and rejects unsafe or root inputs', () => {
    expect(normalizeAuthLoginPath('/app/login')).toBe('/app/login');
    expect(normalizeAuthLoginPath('app/login/')).toBe('/app/login');
    expect(normalizeAuthLoginPath('  /login/ ')).toBe('/login');
    expect(normalizeAuthLoginPath('')).toBe('/login');
    expect(normalizeAuthLoginPath('/')).toBe('/login');
    expect(normalizeAuthLoginPath('//evil.example/login')).toBe('/login');
    expect(normalizeAuthLoginPath('/app/login?x=1')).toBe('/login');
    expect(normalizeAuthLoginPath('/app/login#frag')).toBe('/login');
  });
});

describe('loginRedirectPath', () => {
  it('targets bare /login for the root path', () => {
    expect(loginRedirectPath('/')).toBe('/login');
  });

  it('appends the path as a hash fragment for a non-root path', () => {
    expect(loginRedirectPath('/protected')).toBe('/login#/protected');
  });

  it('uses a custom login path when provided', () => {
    expect(loginRedirectPath('/', '/app/login')).toBe('/app/login');
    expect(loginRedirectPath('/app/sessions', '/app/login')).toBe(
      '/app/login#/app/sessions',
    );
  });
});

describe('createLoginRedirectGuard', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('redirects to the target login path preserving query parameters and hash fragment', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([])],
    });
    const router = TestBed.inject(Router);
    const guard = createLoginRedirectGuard('/app/login');
    const result = TestBed.runInInjectionContext(() =>
      guard(
        {} as never,
        {
          url: '/login?returnTo=%2Fapp%2Fgroups&switch=1#/app/sessions',
        } as RouterStateSnapshot,
      ),
    ) as UrlTree;
    expect(router.serializeUrl(result)).toBe(
      '/app/login?returnTo=%2Fapp%2Fgroups&switch=1#/app/sessions',
    );
  });
});

describe('sneatAuthGuard', () => {
  const parseUrl = vi.fn((url: string) => ({ url }) as unknown as UrlTree);

  function run(
    authStatus$: BehaviorSubject<AuthStatus>,
    url = '/protected',
    customLoginPath?: string,
  ) {
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { parseUrl } },
        {
          provide: SneatAuthStateService,
          useValue: { authStatus: authStatus$ },
        },
        ...(customLoginPath ? [provideAuthLoginPath(customLoginPath)] : []),
      ],
    });
    const state = { url } as RouterStateSnapshot;
    return TestBed.runInInjectionContext(() =>
      sneatAuthGuard(
        {} as never,
        state,
      ) as Promise<boolean | UrlTree>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.resetTestingModule();
  });

  it('admits a signed-in visitor', async () => {
    const result = await run(
      new BehaviorSubject<AuthStatus>('authenticated'),
    );
    expect(result).toBe(true);
    expect(parseUrl).not.toHaveBeenCalled();
  });

  it('redirects a signed-out visitor to /login with the attempted path as a hash', async () => {
    const result = await run(
      new BehaviorSubject<AuthStatus>('notAuthenticated'),
      '/protected',
    );
    expect(parseUrl).toHaveBeenCalledWith('/login#/protected');
    expect((result as { url: string }).url).toBe('/login#/protected');
  });

  it('redirects a signed-out visitor to custom AUTH_LOGIN_PATH when provided', async () => {
    const result = await run(
      new BehaviorSubject<AuthStatus>('notAuthenticated'),
      '/app/sessions',
      '/app/login',
    );
    expect(parseUrl).toHaveBeenCalledWith('/app/login#/app/sessions');
    expect((result as { url: string }).url).toBe('/app/login#/app/sessions');
  });

  it('redirects to bare /login when the attempted path is the root', async () => {
    await run(new BehaviorSubject<AuthStatus>('notAuthenticated'), '/');
    expect(parseUrl).toHaveBeenCalledWith('/login');
  });

  it('waits out the initial "authenticating" status before deciding', async () => {
    const authStatus$ = new BehaviorSubject<AuthStatus>('authenticating');
    const pending = run(authStatus$, '/protected');

    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(parseUrl).not.toHaveBeenCalled();

    authStatus$.next('authenticated');
    const result = await pending;
    expect(result).toBe(true);
  });
});

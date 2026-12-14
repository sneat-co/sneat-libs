import { addIcons } from 'ionicons';
import { businessOutline } from 'ionicons/icons';
import { AuthProviderButtonsComponent } from '@sneat/auth-ui/provider-buttons';
import { NgTemplateOutlet } from '@angular/common';
import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  IPendingCredentialLink,
  ISignInFailure,
  ISneatAuthState,
  ISneatUserState,
  SneatAuthStateService,
  SneatUserService,
} from '@sneat/auth-core';
import { ErrorLogger } from '@sneat/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { AUTH_UI_LABELS, AUTH_UI_LABELS_RU } from '../../i18n/auth-ui-labels';
import { AUTH_PANEL_UI_CONFIG } from './auth-panel-ui-config';
import { AuthPanelComponent } from './auth-panel.component';

describe('AuthPanelComponent', () => {
  let fixture: ComponentFixture<AuthPanelComponent>;
  let states: BehaviorSubject<ISneatUserState>;
  let authStates: BehaviorSubject<ISneatAuthState>;
  const signInWith = vi.fn();
  const retryUserRecordInitialization = vi.fn();
  let pendingCredentialLink: IPendingCredentialLink | undefined;
  let pendingCredentialLinkChanges: Subject<IPendingCredentialLink | undefined>;
  const logError = vi.fn();
  let signInFailureChanges: BehaviorSubject<ISignInFailure | undefined>;
  const reportSignInFailure = vi.fn();
  const dismissSignInFailure = vi.fn();

  beforeEach(async () => {
    // The host app already registers the panel's company-SSO icon.
    addIcons({ 'business-outline': businessOutline });
    sessionStorage.clear();
    retryUserRecordInitialization.mockClear();
    signInWith.mockReset();
    logError.mockReset();
    pendingCredentialLink = undefined;
    pendingCredentialLinkChanges = new Subject();
    signInFailureChanges = new BehaviorSubject<ISignInFailure | undefined>(
      undefined,
    );
    reportSignInFailure.mockReset();
    dismissSignInFailure.mockReset();
    states = new BehaviorSubject<ISneatUserState>({ status: 'authenticating' });
    authStates = new BehaviorSubject<ISneatAuthState>({
      status: 'authenticating',
    });
    await TestBed.configureTestingModule({
      imports: [AuthPanelComponent],
      providers: [
        {
          provide: SneatAuthStateService,
          useValue: {
            authState: authStates.asObservable(),
            signInWith,
            get pendingCredentialLink() {
              return pendingCredentialLink;
            },
            get pendingCredentialLinkChanges() {
              return pendingCredentialLinkChanges.asObservable();
            },
            get signInFailureChanges() {
              return signInFailureChanges.asObservable();
            },
            reportSignInFailure,
            dismissSignInFailure,
          },
        },
        {
          provide: SneatUserService,
          useValue: {
            userState: states.asObservable(),
            onUserSignedIn: vi.fn(),
            retryUserRecordInitialization,
          },
        },
        {
          provide: ErrorLogger,
          useValue: { logError },
        },
      ],
    })
      .overrideComponent(AuthPanelComponent, {
        set: {
          imports: [NgTemplateOutlet, AuthProviderButtonsComponent],
          schemas: [CUSTOM_ELEMENTS_SCHEMA],
        },
      })
      .compileComponents();
  });

  function create(returnTo?: string): AuthPanelComponent {
    fixture = TestBed.createComponent(AuthPanelComponent);
    fixture.componentRef.setInput('returnTo', returnTo);
    return fixture.componentInstance;
  }

  function widget() {
    return (fixture.nativeElement as HTMLElement).querySelector(
      'sneat-sign-in',
    );
  }

  function providerButtons(): HTMLButtonElement[] {
    return Array.from(
      widget()?.shadowRoot?.querySelectorAll<HTMLButtonElement>('.provider') ??
        [],
    );
  }

  it('renders the Web Component and managed email by default', async () => {
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Quick login');
    expect(
      fixture.nativeElement.querySelector('sneat-auth-provider-buttons'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('sneat-login-with-telegram'),
    ).not.toBeNull();
    await vi.waitFor(() => expect(providerButtons()).toHaveLength(5));
    expect(
      providerButtons().map((button) => button.textContent?.trim()),
    ).toEqual([
      'Sign in with Google',
      'Sign in with Apple',
      'Sign in with Microsoft',
      'Sign in with Facebook',
      'Sign in with GitHub',
    ]);
    expect(
      widget()
        ?.shadowRoot?.querySelector<HTMLSlotElement>('slot[name=email-form]')
        ?.assignedElements()[0]
        .querySelector('sneat-email-login-form'),
    ).not.toBeNull();
  });

  it('uses the Web Component with a partial config and applies the allowlist', async () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: {
        showQuickLoginHeader: false,
        quickLoginProviders: ['google.com', 'microsoft.com', 'github.com'],
      },
    });
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Quick login');
    expect(
      fixture.nativeElement.querySelector('sneat-login-with-telegram'),
    ).toBeNull();
    await vi.waitFor(() => expect(providerButtons()).toHaveLength(3));
    expect(
      providerButtons().map((button) => button.dataset['provider']),
    ).toEqual(['google.com', 'microsoft.com', 'github.com']);
  });

  it('localizes the default widget and keeps the Angular label overrides', async () => {
    const labels = signal(AUTH_UI_LABELS_RU);
    TestBed.overrideProvider(AUTH_UI_LABELS, { useValue: labels });
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: { quickLoginProviders: ['github.com'] },
    });
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    await vi.waitFor(() => expect(providerButtons()).toHaveLength(1));
    expect(widget()?.lang).toBe('ru');
    expect(providerButtons()[0].textContent?.trim()).toBe(
      AUTH_UI_LABELS_RU.loginWith('GitHub'),
    );
    expect(
      widget()
        ?.shadowRoot?.querySelector('[role=group]')
        ?.getAttribute('aria-label'),
    ).toBe(AUTH_UI_LABELS_RU.quickLogin);

    labels.update((current) => ({
      ...current,
      loginWith: (provider) => `Git ${provider}`,
    }));
    fixture.detectChanges();
    await vi.waitFor(() =>
      expect(providerButtons()[0].textContent?.trim()).toBe('Git GitHub'),
    );
  });

  it('keeps Telegram visible with its heading when the browser allowlist contains only Telegram', async () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: { quickLoginProviders: ['telegram'] },
    });
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    await vi.waitFor(() =>
      expect(widget()?.shadowRoot?.querySelector('slot')).toBeTruthy(),
    );
    expect(providerButtons()).toHaveLength(0);
    expect(fixture.nativeElement.textContent).toContain('Quick login');
    expect(
      fixture.nativeElement.querySelector('sneat-login-with-telegram'),
    ).not.toBeNull();
  });

  it('keeps allowed OAuth controls and hides Telegram on native platforms', async () => {
    const native = vi
      .spyOn(Capacitor, 'isNativePlatform')
      .mockReturnValue(true);
    try {
      TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
        useValue: { quickLoginProviders: ['apple.com', 'telegram'] },
      });
      authStates.next({ status: 'notAuthenticated' });
      create();
      fixture.detectChanges();
      await vi.waitFor(() => expect(providerButtons()).toHaveLength(1));
      expect(providerButtons()[0].dataset['provider']).toBe('apple.com');
      expect(
        fixture.nativeElement.querySelector('sneat-login-with-telegram'),
      ).toBeNull();
    } finally {
      native.mockRestore();
    }
  });

  it('keeps projected email and provider sign-in from competing', async () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: {
        quickLoginProviders: ['google.com'],
      },
    });
    authStates.next({ status: 'notAuthenticated' });
    signInWith.mockReturnValue(new Promise(() => undefined));
    const panel = create();
    fixture.detectChanges();
    const widget = (fixture.nativeElement as HTMLElement).querySelector(
      'sneat-sign-in',
    );
    const provider = () =>
      widget?.shadowRoot?.querySelector<HTMLButtonElement>('.provider');
    const emailInert = () =>
      !!widget?.shadowRoot
        ?.querySelector('slot[name=email-form]')
        ?.closest('[inert]');
    await vi.waitFor(() => expect(provider()?.disabled).toBe(false));

    panel['onEmailFormStatusChanged']('emailLink');
    fixture.detectChanges();
    await vi.waitFor(() => expect(provider()?.disabled).toBe(true));
    expect(emailInert()).toBe(false);
    provider()?.click();
    expect(signInWith).not.toHaveBeenCalled();

    panel['onEmailFormStatusChanged'](undefined);
    fixture.detectChanges();
    await vi.waitFor(() => expect(provider()?.disabled).toBe(false));
    provider()?.click();
    expect(signInWith).toHaveBeenCalledExactlyOnceWith('google.com');
    await vi.waitFor(() => expect(emailInert()).toBe(true));
  });

  it('preserves focus on the active managed provider through a failed popup', async () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: {
        useWebComponentProviders: true,
        quickLoginProviders: ['google.com', 'github.com'],
      },
    });
    const popup = Promise.withResolvers<never>();
    signInWith.mockReturnValue(popup.promise);
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    const widget = (fixture.nativeElement as HTMLElement).querySelector(
      'sneat-sign-in',
    );
    const provider = () =>
      widget?.shadowRoot?.querySelector<HTMLButtonElement>(
        '[data-provider="github.com"]',
      );
    await vi.waitFor(() => expect(provider()?.disabled).toBe(false));
    provider()?.focus();
    provider()?.click();
    fixture.detectChanges();

    await vi.waitFor(() =>
      expect(provider()?.getAttribute('aria-disabled')).toBe('true'),
    );
    expect(provider()?.disabled).toBe(false);
    expect(provider()?.tabIndex).toBe(-1);
    expect(widget?.shadowRoot?.activeElement).toBe(provider());
    expect(
      widget?.shadowRoot
        ?.querySelector('slot[name=email-form]')
        ?.closest('[inert]'),
    ).toBeTruthy();

    popup.reject(new Error('Mock popup failed'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(provider()?.getAttribute('aria-disabled')).toBeNull();
    });
    expect(reportSignInFailure).toHaveBeenCalledWith(
      expect.any(Error),
      'github.com',
    );
    expect(widget?.shadowRoot?.activeElement).toBe(provider());
  });

  it('keeps the Ionic provider layout and busy state when explicitly opted out', async () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: { useWebComponentProviders: false },
    });
    authStates.next({ status: 'notAuthenticated' });
    signInWith.mockReturnValue(new Promise(() => undefined));
    create();
    fixture.detectChanges();
    expect(widget()).toBeNull();
    const google = fixture.nativeElement.querySelector(
      '[data-provider="google.com"]',
    ) as HTMLElement;
    google.click();
    await fixture.whenStable();
    expect(signInWith).toHaveBeenCalledExactlyOnceWith('google.com');
    for (const item of fixture.nativeElement.querySelectorAll('ion-item'))
      expect(item.disabled).toBe(true);
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('sneat-login-with-telegram'),
    ).not.toBeNull();
  });

  it('hides the company SSO button by default', () => {
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[routerLink="/sso"]'),
    ).toBeNull();
    expect(fixture.nativeElement.innerHTML).not.toContain(
      'Sign in with company SSO',
    );
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
  });

  it('shows the company SSO button when a website opts in', () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: { showCompanySso: true },
    });
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[routerLink="/sso"]'),
    ).not.toBeNull();
    expect(fixture.nativeElement.innerHTML).toContain(
      'Sign in with company SSO',
    );
  });

  it('renders managed email with no quick login options for an empty allowlist', async () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: { quickLoginProviders: [] },
    });
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    await vi.waitFor(() =>
      expect(widget()?.shadowRoot?.querySelector('slot')).toBeTruthy(),
    );
    expect(providerButtons()).toHaveLength(0);
    expect(fixture.nativeElement.textContent).not.toContain('Quick login');
    expect(
      fixture.nativeElement.querySelector('sneat-login-with-telegram'),
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
  });

  it('waits for the matching user record after Firebase identity is authenticated', () => {
    const component = create('/subscribe?plan=pro&period=yearly&checkout=test');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));

    fixture.detectChanges();
    authStates.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user: { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'],
    });
    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });

    // A stale record for the previous identity must not release checkout.
    states.next({
      status: 'authenticated',
      user: { uid: 'previous-buyer' } as ISneatUserState['user'],
      record: {} as NonNullable<ISneatUserState['record']>,
    });
    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });

    states.next({
      status: 'authenticated',
      user: { uid: 'buyer', isAnonymous: false } as ISneatUserState['user'],
    });
    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });

    states.next({
      status: 'authenticated',
      user: { uid: 'buyer', isAnonymous: false } as ISneatUserState['user'],
      record: {} as NonNullable<ISneatUserState['record']>,
      userRecordStatus: 'loading',
    });
    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });

    states.next({
      status: 'authenticated',
      user: { uid: 'buyer', isAnonymous: false } as ISneatUserState['user'],
      record: {} as NonNullable<ISneatUserState['record']>,
      userRecordStatus: 'ready',
    });
    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: true });

    authStates.next({ status: 'notAuthenticated' });
    expect(ready.at(-1)).toEqual({ uid: undefined, ready: false });
  });

  it('reports a preloaded account after the continuation input is bound', () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: { showCompanySso: true },
    });
    states.next({
      status: 'authenticated',
      user: { uid: 'buyer', isAnonymous: false } as ISneatUserState['user'],
      record: {} as NonNullable<ISneatUserState['record']>,
      userRecordStatus: 'ready',
    });
    const component = create(
      '/business/checkout?planID=datatug-business-usage-annual&spaceID=space_1',
    );
    authStates.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user: { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'],
    });
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));

    fixture.detectChanges();

    expect(ready).toEqual([{ uid: 'buyer', ready: true }]);
    expect(fixture.nativeElement.textContent).toContain(
      'Sign in with company SSO',
    );
  });

  it('does not report a persisted account ready when its current token is missing', () => {
    const component = create('/subscribe?plan=pro&period=monthly');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));
    fixture.detectChanges();
    const user = { uid: 'buyer', isAnonymous: false };
    authStates.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: null,
      user,
    });
    states.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: {} as NonNullable<ISneatUserState['record']>,
      userRecordStatus: 'ready',
    });

    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });
  });

  it('does not report ready while a matching record outlives a failed token', () => {
    const component = create('/subscribe?plan=pro&period=monthly');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));
    fixture.detectChanges();
    const user = { uid: 'buyer', isAnonymous: false };
    states.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: {} as NonNullable<ISneatUserState['record']>,
      userRecordStatus: 'ready',
    });
    authStates.next({
      status: 'authenticated',
      loadingPhase: 'failed',
      token: 'old-token',
      user,
    });
    fixture.detectChanges();

    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
  });

  it('never reports an anonymous identity as checkout-ready', () => {
    const component = create('/subscribe?plan=pro&period=monthly');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));
    fixture.detectChanges();
    const anonymous = {
      uid: 'anon',
      isAnonymous: true,
    } as ISneatAuthState['user'];
    authStates.next({ status: 'authenticated', user: anonymous });
    states.next({
      status: 'authenticated',
      user: anonymous as ISneatUserState['user'],
      record: {} as NonNullable<ISneatUserState['record']>,
      userRecordStatus: 'ready',
    });

    expect(ready.at(-1)).toEqual({ uid: 'anon', ready: false });
  });

  it('keeps account initialization failures out of the credential form and offers retry', () => {
    const component = create('/subscribe?plan=pro&period=monthly');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));
    fixture.detectChanges();
    const user = { uid: 'buyer', isAnonymous: false };
    authStates.next({ status: 'authenticated', user });
    states.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' } as NonNullable<ISneatUserState['record']>,
      userRecordStatus: 'failed',
    });
    fixture.detectChanges();

    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });
    expect(fixture.nativeElement.textContent).toContain(
      'Your account is still being prepared.',
    );
    const retry = fixture.nativeElement.querySelector('ion-button');
    expect(retry?.textContent).toContain('Retry account setup');
    retry?.click();
    expect(retryUserRecordInitialization).toHaveBeenCalledOnce();
  });

  it('keeps checkout unready and restores existing sign-in controls after token failure', () => {
    TestBed.overrideProvider(AUTH_PANEL_UI_CONFIG, {
      useValue: { showCompanySso: true },
    });
    const component = create('/subscribe?plan=pro&period=monthly');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));
    fixture.detectChanges();
    const user = { uid: 'buyer', isAnonymous: false };
    authStates.next({
      status: 'authenticated',
      loadingPhase: 'failed',
      user,
    });
    states.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      userRecordStatus: 'loading',
    });
    fixture.detectChanges();

    expect(ready.at(-1)).toEqual({ uid: 'buyer', ready: false });
    expect(fixture.nativeElement.textContent).toContain(
      "We couldn't complete sign-in.",
    );
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain(
      'Sign in with company SSO',
    );
    expect(fixture.nativeElement.textContent).not.toContain(
      'Retry account setup',
    );
    expect(retryUserRecordInitialization).not.toHaveBeenCalled();
  });

  it('restores credentials after auth failure even without a current user', () => {
    const component = create('/subscribe?plan=pro&period=monthly');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));
    fixture.detectChanges();
    authStates.next({ status: 'authenticating', loadingPhase: 'failed' });
    states.next({ status: 'authenticating' });
    fixture.detectChanges();

    expect(ready.at(-1)).toEqual({ uid: undefined, ready: false });
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
  });

  it('restores credentials after auth failure for an anonymous identity', () => {
    const component = create('/subscribe?plan=pro&period=monthly');
    const ready: Array<{ uid?: string; ready: boolean }> = [];
    component.accountReadyChange.subscribe((value) => ready.push(value));
    fixture.detectChanges();
    const anonymous = {
      uid: 'anon',
      isAnonymous: true,
    } as ISneatAuthState['user'];
    authStates.next({
      status: 'authenticated',
      loadingPhase: 'failed',
      user: anonymous,
    });
    states.next({
      status: 'authenticated',
      user: anonymous as ISneatUserState['user'],
    });
    fixture.detectChanges();

    expect(ready.at(-1)).toEqual({ uid: 'anon', ready: false });
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
  });

  it('clears a resolved provider busy state when token loading later fails', async () => {
    signInWith.mockResolvedValue(undefined);
    const component = create('/subscribe?plan=pro&period=monthly');
    fixture.detectChanges();

    await (
      component as unknown as { loginWith(provider: string): Promise<void> }
    ).loginWith('google.com');
    authStates.next({
      status: 'authenticated',
      loadingPhase: 'failed',
      user: { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'],
    });
    states.next({
      status: 'authenticated',
      user: { uid: 'buyer' } as ISneatUserState['user'],
    });
    fixture.detectChanges();

    expect(signInWith).toHaveBeenCalledWith('google.com');
    await vi.waitFor(() => expect(providerButtons()).toHaveLength(5));
    expect(
      providerButtons().every(
        (button) => !button.disabled && !button.hasAttribute('aria-disabled'),
      ),
    ).toBe(true);
  });

  it('keeps a bounded redirect intent while provider auth is pending', async () => {
    let resolveSignIn!: () => void;
    signInWith.mockReturnValue(
      new Promise<void>((resolve) => (resolveSignIn = resolve)),
    );
    const component = create('/reports?view=recent');

    const pendingSignIn = (
      component as unknown as { loginWith(provider: string): Promise<void> }
    ).loginWith('google.com');
    expect(sessionStorage.length).toBe(1);
    const key = sessionStorage.key(0);
    expect(key).toBeTruthy();
    const storedIntent = key ? sessionStorage.getItem(key) : null;
    expect(storedIntent).toBeTruthy();
    expect(JSON.parse(storedIntent || '{}').returnTo).toBe(
      '/reports?view=recent',
    );

    resolveSignIn();
    await pendingSignIn;
    expect(sessionStorage.length).toBe(0);
  });

  const githubLink: IPendingCredentialLink = {
    providerId: 'github.com',
    email: 'me@example.com',
    createdAt: 0,
    credential: {},
  };
  const accountExists = {
    code: 'auth/account-exists-with-different-credential',
  };

  it('explains how to connect a provider whose email already has an account', async () => {
    signInWith.mockImplementation(async () => {
      pendingCredentialLink = githubLink;
      pendingCredentialLinkChanges.next(githubLink);
      throw accountExists;
    });
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    const github = () =>
      providerButtons().find(
        (button) => button.dataset['provider'] === 'github.com',
      );
    await vi.waitFor(() => expect(github()).toBeTruthy());
    github()?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain(
        "we'll connect GitHub to it automatically",
      );
    });
    expect(signInWith).toHaveBeenCalledExactlyOnceWith('github.com');

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('me@example.com already has an account.');
    // The email stays bold, as before the labels moved into label sets.
    expect(
      fixture.nativeElement.querySelector('[role="alert"] p b')?.textContent,
    ).toBe('me@example.com');
    expect(logError).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(providerButtons()).toHaveLength(5);
      for (const button of providerButtons()) {
        expect(button.disabled).toBe(false);
        expect(button.hasAttribute('aria-disabled')).toBe(false);
      }
    });
  });

  it('does not promise automatic linking when no credential could be kept', async () => {
    signInWith.mockRejectedValue(accountExists);
    const component = create();
    fixture.detectChanges();

    await (
      component as unknown as { loginWith(provider: string): Promise<void> }
    ).loginWith('github.com');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('This email already has an account.');
    expect(text).toContain('then connect GitHub from your account page');
    expect(text).not.toContain('automatically');
  });

  it('names the provider being signed in with, not an older pending link', async () => {
    pendingCredentialLink = { ...githubLink, providerId: 'google.com' };
    signInWith.mockRejectedValue(accountExists);
    const component = create();
    fixture.detectChanges();

    await (
      component as unknown as { loginWith(provider: string): Promise<void> }
    ).loginWith('github.com');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'then connect GitHub from your account page',
    );
  });

  it('shows a pending link from a redirect sign-in that resolves after render', () => {
    create();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('already has');

    pendingCredentialLinkChanges.next(githubLink);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      "we'll connect GitHub to it automatically",
    );
  });

  it('logs other provider sign-in errors', async () => {
    signInWith.mockRejectedValue(new Error('boom'));
    const component = create();
    fixture.detectChanges();

    await (
      component as unknown as { loginWith(provider: string): Promise<void> }
    ).loginWith('github.com');

    expect(logError).toHaveBeenCalled();
    // ...and explains them on the page, not only in the console.
    expect(reportSignInFailure).toHaveBeenCalledWith(
      expect.any(Error),
      'github.com',
    );
  });

  it('does not explain a sign-in the user cancelled', async () => {
    signInWith.mockRejectedValue({ code: 'auth/popup-closed-by-user' });
    const component = create();
    fixture.detectChanges();

    await (
      component as unknown as { loginWith(provider: string): Promise<void> }
    ).loginWith('google.com');

    expect(reportSignInFailure).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it('passes a sign-in failure to the notice and retries or dismisses it', () => {
    authStates.next({ status: 'notAuthenticated' });
    signInWith.mockReturnValue(new Promise(() => undefined));
    create();
    fixture.detectChanges();
    const failure: ISignInFailure = {
      summary: "Sign-in with Google didn't complete",
      providerId: 'google.com',
      code: 'redirect-result-empty',
      host: 'example.app',
      hints: ['Try again.'],
    };
    signInFailureChanges.next(failure);
    fixture.detectChanges();
    const notice = fixture.debugElement.query(
      (de) => de.name === 'sneat-sign-in-failure-notice',
    );
    expect(notice.properties['failure']).toEqual(failure);
    expect(notice.properties['canRetry']).toBe(true);

    notice.triggerEventHandler('dismiss');
    expect(dismissSignInFailure).toHaveBeenCalledOnce();

    notice.triggerEventHandler('retry');
    expect(signInWith).toHaveBeenCalledWith('google.com');
    // Starting the retry clears the old notice.
    expect(dismissSignInFailure).toHaveBeenCalledTimes(2);
  });

  it('clears the failure notice when the panel is destroyed', () => {
    create();
    fixture.detectChanges();
    expect(dismissSignInFailure).not.toHaveBeenCalled();
    fixture.destroy();
    expect(dismissSignInFailure).toHaveBeenCalledOnce();
  });

  it('offers no retry for a provider this panel does not show', () => {
    authStates.next({ status: 'notAuthenticated' });
    create();
    fixture.detectChanges();
    signInFailureChanges.next({
      summary: "Sign-in didn't complete",
      host: 'example.app',
      hints: [],
    });
    fixture.detectChanges();
    const notice = fixture.debugElement.query(
      (de) => de.name === 'sneat-sign-in-failure-notice',
    );
    expect(notice.properties['canRetry']).toBe(false);
    notice.triggerEventHandler('retry');
    expect(signInWith).not.toHaveBeenCalled();
  });

  it('shows auth recovery controls when the wrapper hides normal credentials', () => {
    create('/subscribe?plan=pro&period=monthly');
    fixture.componentRef.setInput('showCredentials', false);
    fixture.detectChanges();
    authStates.next({ status: 'authenticated', loadingPhase: 'failed' });
    states.next({ status: 'authenticated' });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      "We couldn't complete sign-in.",
    );
    expect(
      fixture.nativeElement.querySelector('sneat-email-login-form'),
    ).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain(
      'Sign in with company SSO',
    );
  });
});

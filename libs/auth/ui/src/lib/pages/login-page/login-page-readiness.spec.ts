import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { NavController, ToastController } from '@ionic/angular';
import { SneatApiService } from '@sneat/api';
import {
  ISneatAuthState,
  ISneatUserState,
  SneatAuthStateService,
  SneatUserService,
  UserRecordService,
} from '@sneat/auth-core';
import {
  AnalyticsService,
  APP_INFO,
  clearCurrentSpace,
  ErrorLogger,
  readCurrentSpace,
  SNEAT_FIREBASE_AUTH,
  writeCurrentSpace,
} from '@sneat/core';
import { RANDOM_ID_OPTIONS } from '@sneat/random';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { TelegramLoginConfig } from './telegram-login-config';
import {
  clearLoginRedirectIntent,
  markLoginRedirectIntent,
} from './login-redirect-intent';
import { LoginPageComponent } from './login-page.component';

describe('LoginPageComponent persisted record readiness', () => {
  let fixture: ComponentFixture<LoginPageComponent>;
  let authState: BehaviorSubject<ISneatAuthState>;
  let authStatus: BehaviorSubject<string>;
  let authUser: BehaviorSubject<ISneatAuthState['user']>;
  let userState: BehaviorSubject<ISneatUserState>;
  let navigateRoot: ReturnType<typeof vi.fn>;
  let retryUserRecordInitialization: ReturnType<typeof vi.fn>;
  let queryParams: Record<string, string>;

  beforeEach(async () => {
    authState = new BehaviorSubject<ISneatAuthState>({
      status: 'authenticating',
      loadingPhase: 'checking-session',
    });
    authStatus = new BehaviorSubject('authenticating');
    authUser = new BehaviorSubject<ISneatAuthState['user']>(undefined);
    userState = new BehaviorSubject<ISneatUserState>({
      status: 'authenticating',
    });
    navigateRoot = vi.fn().mockResolvedValue(true);
    retryUserRecordInitialization = vi.fn();
    queryParams = {};

    await TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParams } },
        },
        {
          provide: SneatAuthStateService,
          useValue: {
            authState: authState.asObservable(),
            authStatus: authStatus.asObservable(),
            authUser: authUser.asObservable(),
            pendingCredentialLinkChanges: of(undefined),
            signInFailureChanges: of(undefined),
            dismissSignInFailure: vi.fn(),
            reportSignInFailure: vi.fn(),
            signOut: vi.fn().mockResolvedValue(undefined),
            signInWith: vi.fn(),
          },
        },
        {
          provide: SneatUserService,
          useValue: {
            userState: userState.asObservable(),
            retryUserRecordInitialization,
          },
        },
        { provide: SNEAT_FIREBASE_AUTH, useValue: {} },
        { provide: SneatApiService, useValue: { postAsAnonymous: () => NEVER } },
        { provide: UserRecordService, useValue: { initUserRecord: () => NEVER } },
        { provide: ToastController, useValue: { create: vi.fn() } },
        { provide: RANDOM_ID_OPTIONS, useValue: { len: 9 } },
        { provide: TelegramLoginConfig, useValue: { botID: '' } },
        { provide: NavController, useValue: { navigateRoot } },
        {
          provide: ErrorLogger,
          useValue: {
            logError: vi.fn(),
            logErrorHandler: vi.fn().mockReturnValue(() => undefined),
          },
        },
        { provide: AnalyticsService, useValue: { logEvent: vi.fn() } },
        { provide: APP_INFO, useValue: { appTitle: 'Sneat' } },
      ],
    }).compileComponents();
  });

  function create(resolveSignedOut = true): void {
    fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();
    if (resolveSignedOut) {
      authState.next({ status: 'notAuthenticated', loadingPhase: 'ready' });
      userState.next({ status: 'notAuthenticated' });
      fixture.detectChanges();
    }
  }

  function signedInState(
    userRecordStatus: ISneatUserState['userRecordStatus'],
    uid = 'buyer',
    spaces?: Record<string, unknown>,
  ): void {
    const user = { uid, isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: `${uid}-token`,
      user,
    });
    authStatus.next('authenticated');
    authUser.next(user);
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer', spaces } as ISneatUserState['record'],
      userRecordStatus,
    });
    fixture.detectChanges();
  }

  it('keeps Firebase-authenticated accounts pending until their record is persisted', () => {
    create();
    signedInState('loading');

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Signing you in');
    expect(fixture.nativeElement.textContent).not.toContain('Login with Google');
    expect(fixture.nativeElement.querySelector('sneat-auth-panel')).toBeNull();
  });

  it('shows the shared retry state after account initialization fails', () => {
    create();
    signedInState('failed');

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(
      'Your account is still being prepared.',
    );
    const buttons = fixture.nativeElement.querySelectorAll('ion-button');
    const retry = Array.from(buttons).find((button) =>
      button.textContent.includes('Retry account setup'),
    );
    retry?.click();
    expect(retryUserRecordInitialization).toHaveBeenCalledOnce();
  });

  it('redirects after the newly signed-in matching persisted record is ready', () => {
    create();
    signedInState('ready', 'buyer');

    expect(navigateRoot).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.textContent).toContain('Signing you in');
    expect(fixture.nativeElement.textContent).not.toContain('Continue to Sneat');
  });

  it('keeps an already-authenticated login visit on the account choice panel', () => {
    const user = {
      uid: 'buyer',
      isAnonymous: false,
      displayName: 'Olive Chicken',
      providerId: 'google.com',
      providerData: [{ providerId: 'google.com' }],
    } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    create(false);

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(
      'You’re signed in as Olive Chicken',
    );
    expect(fixture.nativeElement.textContent).toContain('Signed in with Google');
    expect(fixture.nativeElement.textContent).toContain('Continue to Sneat');
    expect(fixture.nativeElement.textContent).toContain('Use another account');
    expect(fixture.nativeElement.querySelector('ion-card[color="success"]')).toBeNull();
    const continueButton = Array.from(
      fixture.nativeElement.querySelectorAll('ion-button'),
    ).find((button) => button.textContent.includes('Continue to Sneat'));
    continueButton?.click();
    expect(navigateRoot).toHaveBeenCalledOnce();
  });

  it('does not guess the current provider from several linked providers', () => {
    const user = {
      uid: 'buyer',
      isAnonymous: false,
      displayName: 'Olive Chicken',
      providerId: 'firebase',
      providerData: [
        { providerId: 'google.com' },
        { providerId: 'github.com' },
      ],
    } as ISneatAuthState['user'];
    authState.next({ status: 'authenticated', loadingPhase: 'ready', token: 'token', user });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    create(false);

    expect(fixture.nativeElement.textContent).not.toContain('Signed in with Google');
    expect(fixture.nativeElement.textContent).not.toContain('Signed in with GitHub');
  });

  it('offers account setup retry after a fresh sign-in record initialization fails', () => {
    create();
    signedInState('failed');

    expect(fixture.nativeElement.textContent).toContain('Your account is still being prepared.');
    expect(fixture.nativeElement.textContent).toContain('Retry account setup');
    expect(fixture.nativeElement.querySelector('ion-spinner')).toBeNull();
  });

  it('auto-continues after signing in again from the existing-account panel', () => {
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({ status: 'authenticated', loadingPhase: 'ready', token: 'old-token', user });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    create(false);

    const useAnotherAccount = Array.from(
      fixture.nativeElement.querySelectorAll('ion-button'),
    ).find((button) => button.textContent.includes('Use another account'));
    useAnotherAccount?.click();
    authState.next({ status: 'notAuthenticated', loadingPhase: 'ready' });
    userState.next({ status: 'notAuthenticated' });
    signedInState('ready');

    expect(navigateRoot).toHaveBeenCalledOnce();
  });

  it('continues to the latest returnTo after sign-in when Ionic reuses the login page', () => {
    create();
    signedInState('ready');
    expect(navigateRoot).toHaveBeenCalledOnce();

    fixture.componentInstance.ionViewWillLeave();
    authState.next({ status: 'notAuthenticated', loadingPhase: 'ready' });
    authStatus.next('notAuthenticated');
    authUser.next(undefined);
    userState.next({ status: 'notAuthenticated' });
    queryParams['returnTo'] = '/new-project?returnUrl=%2Fhome';

    fixture.componentInstance.ionViewWillEnter();
    fixture.detectChanges();
    signedInState('ready');

    expect(navigateRoot).toHaveBeenCalledTimes(2);
    expect(navigateRoot).toHaveBeenLastCalledWith(
      '/new-project?returnUrl=%2Fhome',
    );
  });

  it('shows the account choice again when a reused login page is entered with an existing session', () => {
    const user = {
      uid: 'buyer',
      isAnonymous: false,
      displayName: 'Olive Chicken',
    } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    create(false);
    fixture.componentInstance.ionViewWillLeave();
    fixture.componentInstance.ionViewWillEnter();
    fixture.detectChanges();

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(
      'You’re signed in as Olive Chicken',
    );
  });

  it('shows the account choice for an already-ready cached session and continues to its new target', () => {
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    create(false);
    fixture.componentInstance.ionViewWillLeave();
    queryParams['returnTo'] = '/new-project?returnUrl=%2Fhome';

    fixture.componentInstance.ionViewWillEnter();
    fixture.detectChanges();

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(
      'You’re signed in as buyer',
    );
    const continueButton = Array.from(
      fixture.nativeElement.querySelectorAll('ion-button'),
    ).find((button) => button.textContent.includes('Continue to Sneat'));
    continueButton?.click();
    expect(navigateRoot).toHaveBeenCalledOnce();
    expect(navigateRoot).toHaveBeenCalledWith('/new-project?returnUrl=%2Fhome');
  });

  it('honors a one-use redirect intent without a custom target', () => {
    clearLoginRedirectIntent();
    markLoginRedirectIntent();
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    create(false);

    expect(navigateRoot).toHaveBeenCalledOnce();
    expect(navigateRoot).toHaveBeenCalledWith('/');
    expect(fixture.nativeElement.textContent).not.toContain('Use another account');
    clearLoginRedirectIntent();
  });

  it('waits through initial auth resolution without mistaking an existing session for a fresh sign-in', () => {
    create(false);
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticating',
      loadingPhase: 'getting-token',
      user,
    });
    userState.next({ status: 'authenticating', user: user as ISneatUserState['user'] });
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    fixture.detectChanges();

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('You’re signed in as buyer');
  });

  it('continues after a redirect sign-in returns through a cold auth initialization', () => {
    markLoginRedirectIntent('/reports?view=recent');
    create(false);
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticating',
      loadingPhase: 'getting-token',
      user,
    });
    userState.next({
      status: 'authenticating',
      user: user as ISneatUserState['user'],
      userRecordStatus: 'loading',
    });
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });

    expect(navigateRoot).toHaveBeenCalledWith('/reports?view=recent');
    expect(fixture.nativeElement.textContent).toContain('Signing you in');
    expect(fixture.nativeElement.textContent).not.toContain('Use another account');
  });

  it('uses a safe explicit returnTo after a fresh sign-in', () => {
    queryParams['returnTo'] = '/reports?view=recent';
    create();
    signedInState('ready');

    expect(navigateRoot).toHaveBeenCalledWith('/reports?view=recent');
  });

  it('does not redirect when a ready record belongs to a different identity', () => {
    create();
    signedInState('loading');
    userState.next({
      status: 'authenticated',
      user: { uid: 'previous-buyer' } as ISneatUserState['user'],
      record: { title: 'Old buyer' },
      userRecordStatus: 'ready',
    });
    fixture.detectChanges();

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).not.toContain('Continue');
  });

  it('does not auto-continue or allow manual continuation without a current token', () => {
    create();
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: null,
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    fixture.detectChanges();

    expect(navigateRoot).not.toHaveBeenCalled();
    (
      fixture.componentInstance as unknown as { continueToApp(): void }
    ).continueToApp();
    expect(navigateRoot).not.toHaveBeenCalled();
  });

  it('waits for the matching token after the record snapshot arrives during refresh', () => {
    create();
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticating',
      loadingPhase: 'getting-token',
      token: 'old-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'loading',
    });
    fixture.detectChanges();
    expect(navigateRoot).not.toHaveBeenCalled();

    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    fixture.detectChanges();
    expect(navigateRoot).not.toHaveBeenCalled();

    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'refreshed-token',
      user,
    });
    fixture.detectChanges();
    expect(navigateRoot).toHaveBeenCalledOnce();
  });

  it('offers shared sign-in recovery controls after token retrieval fails', () => {
    create();
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticating',
      loadingPhase: 'failed',
      token: null,
      user,
    });
    userState.next({
      status: 'authenticating',
      user: user as ISneatUserState['user'],
      userRecordStatus: 'loading',
    });
    fixture.detectChanges();

    expect(navigateRoot).not.toHaveBeenCalled();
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

  it('does not flash account choice when ionViewWillEnter fires right after ngOnInit starts a redirect', () => {
    markLoginRedirectIntent('/reports');
    const user = { uid: 'buyer', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    create(false);
    fixture.componentInstance.ionViewWillEnter();
    fixture.detectChanges();

    expect(navigateRoot).toHaveBeenCalledExactlyOnceWith('/reports');
    expect(fixture.nativeElement.textContent).toContain('Signing you in');
    expect(fixture.nativeElement.textContent).not.toContain('Use another account');
    clearLoginRedirectIntent();
  });

  it('ignores stale outgoing-UID emissions during reLogin and restores previous state if signOut fails', async () => {
    const signOut = TestBed.inject(SneatAuthStateService)
      .signOut as ReturnType<typeof vi.fn>;
    let rejectSignOut!: (err: Error) => void;
    signOut.mockImplementationOnce(
      () => new Promise<void>((_, reject) => (rejectSignOut = reject)),
    );

    const user = { uid: 'old-user', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'old-token',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Old' },
      userRecordStatus: 'failed',
    });
    create(false);

    const useAnother = Array.from(
      fixture.nativeElement.querySelectorAll('ion-button'),
    ).find((b) => b.textContent.includes('Use another account'));
    useAnother?.click();
    fixture.detectChanges();

    // Intervening emission for the outgoing user must NOT be treated as a fresh sign-in.
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'old-token',
      user,
    });
    fixture.detectChanges();
    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Signing you in');

    rejectSignOut(new Error('network error'));
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    // Restores existing-needs-recovery (not existing-ready) because record was never ready.
    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Use another account');
    expect(fixture.nativeElement.textContent).not.toContain('Continue to Sneat');
  });

  describe('default destination', () => {
    beforeEach(() => writeCurrentSpace({ id: 'club1', type: 'club' }));
    afterEach(() => clearCurrentSpace());

    it('returns to the remembered space', () => {
      create();
      signedInState('ready', 'buyer', {
        club1: { type: 'club', title: 'Club' },
        fam: { type: 'family', title: 'Family' },
      });
      expect(navigateRoot).toHaveBeenCalledExactlyOnceWith('/space/club/club1');
      expect(readCurrentSpace()?.id).toBe('club1');
    });

    it('forgets the remembered space when it is archived', () => {
      create();
      signedInState('ready', 'buyer', {
        club1: { type: 'club', title: 'Club', status: 'archived' },
        fam: { type: 'family', title: 'Family', status: 'active' },
      });
      expect(navigateRoot).toHaveBeenCalledExactlyOnceWith('/space/family/fam');
      expect(readCurrentSpace()).toBeUndefined();
    });

    it('does not open an archived family space', () => {
      clearCurrentSpace();
      create();
      signedInState('ready', 'buyer', {
        fam: { type: 'family', title: 'Family', status: 'archived' },
      });
      expect(navigateRoot).toHaveBeenCalledExactlyOnceWith('/');
    });
  });

  it('recovers cleanly when navigateRoot returns false or rejects', async () => {
    navigateRoot.mockResolvedValueOnce(false);
    create();
    signedInState('ready');
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeTruthy();
    const retry = Array.from(
      fixture.nativeElement.querySelectorAll('ion-button'),
    ).find((b) => b.textContent.includes('Try again'));
    expect(retry).toBeTruthy();

    navigateRoot.mockResolvedValueOnce(true);
    retry?.click();
    await Promise.resolve();
    fixture.detectChanges();
    expect(navigateRoot).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('Signing you in');
  });
});

describe('LoginPageComponent AUTH_UI_CONFIG single-product mode', () => {
  let fixture: ComponentFixture<LoginPageComponent>;
  let authState: BehaviorSubject<ISneatAuthState>;
  let userState: BehaviorSubject<ISneatUserState>;
  let navigateRoot: ReturnType<typeof vi.fn>;
  let queryParams: Record<string, string>;

  async function setup(
    configOverrides: Parameters<typeof import('./auth-ui-config').provideAuthUiConfig>[0],
  ): Promise<void> {
    const { provideAuthUiConfig } = await import('./auth-ui-config');
    authState = new BehaviorSubject<ISneatAuthState>({
      status: 'authenticating',
      loadingPhase: 'checking-session',
    });
    userState = new BehaviorSubject<ISneatUserState>({
      status: 'authenticating',
    });
    navigateRoot = vi.fn().mockResolvedValue(true);
    queryParams = {};

    await TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        provideRouter([]),
        provideAuthUiConfig(configOverrides),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParams } } },
        {
          provide: SneatAuthStateService,
          useValue: {
            authState: authState.asObservable(),
            authStatus: of('authenticating'),
            authUser: of(undefined),
            pendingCredentialLinkChanges: of(undefined),
            signInFailureChanges: of(undefined),
            dismissSignInFailure: vi.fn(),
            reportSignInFailure: vi.fn(),
            signOut: vi.fn().mockResolvedValue(undefined),
            signInWith: vi.fn(),
          },
        },
        {
          provide: SneatUserService,
          useValue: {
            userState: userState.asObservable(),
            retryUserRecordInitialization: vi.fn(),
          },
        },
        { provide: SNEAT_FIREBASE_AUTH, useValue: {} },
        { provide: SneatApiService, useValue: { postAsAnonymous: () => NEVER } },
        { provide: UserRecordService, useValue: { initUserRecord: () => NEVER } },
        { provide: ToastController, useValue: { create: vi.fn() } },
        { provide: RANDOM_ID_OPTIONS, useValue: { len: 9 } },
        { provide: TelegramLoginConfig, useValue: { botID: '' } },
        { provide: NavController, useValue: { navigateRoot } },
        {
          provide: ErrorLogger,
          useValue: {
            logError: vi.fn(),
            logErrorHandler: vi.fn().mockReturnValue(() => undefined),
          },
        },
        { provide: AnalyticsService, useValue: { logEvent: vi.fn() } },
        { provide: APP_INFO, useValue: { appTitle: 'CommittedMe' } },
      ],
    }).compileComponents();
  }

  it('auto-continues existing ready session to postAuthFallback, hides Sneat copy and support email, and uses document back link', async () => {
    await setup({
      postAuthFallback: () => '/app',
      autoContinueExistingSession: true,
      backHref: '/',
      backMode: 'document',
      copy: { showSneatAccountLead: false, supportEmail: null },
    });
    const user = { uid: 'u1', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 't1',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: {
        title: 'Alex',
        spaces: { vaoyj: { type: 'family', title: 'Family' } },
      },
      userRecordStatus: 'ready',
    });

    fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();

    expect(navigateRoot).toHaveBeenCalledExactlyOnceWith('/app');
    expect(fixture.nativeElement.textContent).not.toContain('Use another account');
    expect(fixture.nativeElement.textContent).not.toContain('Sneat account');
    expect(fixture.nativeElement.textContent).not.toContain('help@sneat.app');
    const backBtn = fixture.nativeElement.querySelector(
      'ion-header ion-button',
    ) as (HTMLElement & { href?: string }) | null;
    expect(backBtn).toBeTruthy();
    expect(backBtn?.getAttribute('href') || backBtn?.href).toBe('/');
    expect(
      fixture.nativeElement.querySelector('ion-header ion-back-button'),
    ).toBeNull();
  });

  it('shows recovery card when autoContinueExistingSession is enabled but account setup failed', async () => {
    await setup({
      postAuthFallback: () => '/app',
      autoContinueExistingSession: true,
      copy: { showSneatAccountLead: false, supportEmail: null },
    });
    const user = { uid: 'u1', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 't1',
      user,
    });
    userState.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Alex' },
      userRecordStatus: 'failed',
    });

    fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();

    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Use another account');
    expect(fixture.nativeElement.textContent).toContain('Retry account setup');
  });

  it('honors ?switch=1 and consumes it so the newly signed-in account auto-continues to /app', async () => {
    await setup({
      postAuthFallback: () => '/app',
      autoContinueExistingSession: true,
    });
    queryParams['switch'] = '1';
    queryParams['returnTo'] = '/app/login'; // rejected as auth entry target -> falls back to /app
    const user1 = { uid: 'u1', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 't1',
      user: user1,
    });
    userState.next({
      status: 'authenticated',
      user: user1 as ISneatUserState['user'],
      record: { title: 'Account 1' },
      userRecordStatus: 'ready',
    });

    fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();
    expect(navigateRoot).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Use another account');

    const useAnother = Array.from(
      fixture.nativeElement.querySelectorAll('ion-button'),
    ).find((b) => b.textContent.includes('Use another account'));
    useAnother?.click();
    authState.next({ status: 'notAuthenticated', loadingPhase: 'ready' });
    userState.next({ status: 'notAuthenticated' });
    fixture.detectChanges();

    const user2 = { uid: 'u2', isAnonymous: false } as ISneatAuthState['user'];
    authState.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 't2',
      user: user2,
    });
    userState.next({
      status: 'authenticated',
      user: user2 as ISneatUserState['user'],
      record: { title: 'Account 2' },
      userRecordStatus: 'ready',
    });
    fixture.detectChanges();

    expect(navigateRoot).toHaveBeenCalledExactlyOnceWith('/app');
  });
});

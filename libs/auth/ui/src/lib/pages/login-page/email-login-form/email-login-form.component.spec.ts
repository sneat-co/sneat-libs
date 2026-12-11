import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular';
import { NEVER, of, throwError } from 'rxjs';
import { SneatApiService } from '@sneat/api';
import { SneatUserService } from '@sneat/auth-core';
import {
  AnalyticsService,
  APP_INFO,
  ErrorLogger,
  SNEAT_FIREBASE_AUTH,
} from '@sneat/core';
import { RandomIdService } from '@sneat/random';
import { EmailLoginFormComponent } from './email-login-form.component';

const firebaseAuthMocks = vi.hoisted(() => ({
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendSignInLinkToEmail: vi.fn(),
  sendEmailVerification: vi.fn(),
}));

vi.mock('firebase/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/auth')>()),
  ...firebaseAuthMocks,
}));

describe('EmailLoginFormComponent', () => {
  let fixture: ComponentFixture<EmailLoginFormComponent>;
  const logError = vi.fn();
  const logEvent = vi.fn();
  const toastCreate = vi.fn();
  const withdrawSignUp = vi.fn();
  const accountCreated = vi.fn();
  const expectEmailSignUp = vi.fn();
  const post = vi.fn();
  const setApiAuthToken = vi.fn();
  const firebaseAuth: { currentUser?: { uid: string } } = {};
  const postAsAnonymous = vi.fn();

  beforeEach(async () => {
    localStorage.removeItem('emailForSignIn');
    vi.clearAllMocks();
    // ion-icon fetches its SVG assets from the happy-dom origin, which has no server (ECONNREFUSED noise).
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('', { status: 404 }),
    );
    firebaseAuthMocks.sendEmailVerification.mockResolvedValue(undefined);
    firebaseAuth.currentUser = { uid: 'new-uid' };
    expectEmailSignUp.mockReturnValue({
      accountCreated,
      withdraw: withdrawSignUp,
    });
    postAsAnonymous.mockReturnValue(of(undefined));
    await TestBed.configureTestingModule({
      imports: [EmailLoginFormComponent],
      providers: [
        {
          provide: APP_INFO,
          useValue: { appId: 'test', appTitle: 'Test' },
        },
        {
          provide: AnalyticsService,
          useValue: { logEvent },
        },
        {
          provide: ErrorLogger,
          useValue: { logError, logErrorHandler: () => vi.fn() },
        },
        { provide: ToastController, useValue: { create: toastCreate } },
        { provide: SNEAT_FIREBASE_AUTH, useValue: firebaseAuth },
        {
          provide: RandomIdService,
          useValue: { newRandomId: () => 'test-id' },
        },
        {
          provide: SneatApiService,
          useValue: {
            post,
            postAsAnonymous,
            setApiAuthToken,
          },
        },
        {
          provide: SneatUserService,
          useValue: { expectEmailSignUp },
        },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    })
      .overrideComponent(EmailLoginFormComponent, {
        set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem('emailForSignIn');
  });

  function create(
    initialMode?: 'sign-in' | 'sign-up',
  ): EmailLoginFormComponent {
    fixture = TestBed.createComponent(EmailLoginFormComponent);
    if (initialMode) {
      fixture.componentRef.setInput('initialMode', initialMode);
    }
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  function selectedMode(component: EmailLoginFormComponent): 'in' | 'up' {
    return (component as unknown as { sign: () => 'in' | 'up' }).sign();
  }

  describe('password reset requests', () => {
    let baseElement: HTMLBaseElement | undefined;

    afterEach(() => {
      baseElement?.remove();
      baseElement = undefined;
    });

    function setAppBase(href: string): void {
      baseElement = document.createElement('base');
      baseElement.href = href;
      document.head.prepend(baseElement);
      // The shared Ionic test setup fixes baseURI instead of following the DOM.
      vi.spyOn(document, 'baseURI', 'get').mockReturnValue(baseElement.href);
    }

    function setEmail(component: EmailLoginFormComponent, email: string): void {
      (component as unknown as { email: { set(value: string): void } }).email.set(
        email,
      );
    }

    function signingWith(component: EmailLoginFormComponent): unknown {
      return (
        component as unknown as { signingWith: () => unknown }
      ).signingWith();
    }

    it('sends an anonymous request with a same-origin return URL', () => {
      setAppBase('/');
      const component = create();
      fixture.componentRef.setInput('returnTo', '/dashboard?tab=activity');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.resetPassword();
      component.resetPassword();

      expect(postAsAnonymous).toHaveBeenCalledWith(
        'auth/request-password-reset',
        {
          email: 'person@example.test',
          returnUrl: new URL(
            '/dashboard?tab=activity',
            window.location.origin,
          ).toString(),
        },
      );
      expect(postAsAnonymous).toHaveBeenCalledTimes(1);
      expect(signingWith(component)).toBe('resetPassword');
    });

    it('keeps the return route under the application base path', () => {
      setAppBase('/app/');
      const component = create();
      fixture.componentRef.setInput('returnTo', '/dashboard?tab=activity');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.resetPassword();

      expect(postAsAnonymous).toHaveBeenCalledExactlyOnceWith(
        'auth/request-password-reset',
        {
          email: 'person@example.test',
          returnUrl: `${window.location.origin}/app/dashboard?tab=activity`,
        },
      );
    });

    it.each([
      { returnTo: undefined, path: '/app/login' },
      { returnTo: '/', path: '/app/' },
      {
        returnTo: '/docs:today?tab=activity',
        path: '/app/docs:today?tab=activity',
      },
      { returnTo: '/dashboard?access%5Ftoken=fixture', path: '/app/login' },
      { returnTo: '/dashboard#activity', path: '/app/login' },
    ])(
      'resolves $returnTo to $path under the application base',
      ({ returnTo, path }) => {
        setAppBase('/app/');
        const component = create();
        fixture.componentRef.setInput('returnTo', returnTo);
        setEmail(component, 'person@example.test');
        postAsAnonymous.mockReturnValue(NEVER);

        component.resetPassword();

        expect(postAsAnonymous).toHaveBeenCalledExactlyOnceWith(
          'auth/request-password-reset',
          {
            email: 'person@example.test',
            returnUrl: `${window.location.origin}${path}`,
          },
        );
      },
    );

    it.each([
      ['for cross-origin assets', () => 'https://assets.example.test/static/'],
      ['a same-origin blob URL', () => `blob:${window.location.origin}/fixture`],
      [
        'configured with a username',
        () => {
          const base = new URL('/app/', window.location.origin);
          base.username = 'fixture';
          return base.href;
        },
      ],
      [
        'configured with a password',
        () => {
          const base = new URL('/app/', window.location.origin);
          base.password = 'fixture';
          return base.href;
        },
      ],
    ])('uses the page origin when the base URL is %s', (_description, href) => {
      setAppBase(href());
      const component = create();
      fixture.componentRef.setInput('returnTo', '/home');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.resetPassword();

      expect(postAsAnonymous).toHaveBeenCalledExactlyOnceWith(
        'auth/request-password-reset',
        {
          email: 'person@example.test',
          returnUrl: `${window.location.origin}/home`,
        },
      );
    });

    it('uses the app login URL when returnTo attempts an open redirect', () => {
      const component = create();
      fixture.componentRef.setInput('returnTo', '#//evil.example/collect');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.resetPassword();

      expect(postAsAnonymous).toHaveBeenCalledWith(
        'auth/request-password-reset',
        {
          email: 'person@example.test',
          returnUrl: new URL('/login', window.location.origin).toString(),
        },
      );
    });

    it('preserves a safe app return route', () => {
      const component = create();
      fixture.componentRef.setInput('returnTo', '/home');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.resetPassword();

      expect(postAsAnonymous).toHaveBeenCalledWith(
        'auth/request-password-reset',
        {
          email: 'person@example.test',
          returnUrl: new URL('/home', window.location.origin).toString(),
        },
      );
    });

    it('clears busy state and shows an account-neutral success message', () => {
      const component = create();
      setEmail(component, 'person@example.test');
      const present = vi.fn().mockResolvedValue(undefined);
      toastCreate.mockResolvedValue({ present });

      component.resetPassword();

      expect(signingWith(component)).toBeUndefined();
      expect(toastCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('If an account exists'),
        }),
      );
      expect(toastCreate.mock.calls[0][0].message).not.toContain(
        'person@example.test',
      );
    });

    it('clears busy state and reports request errors without Firebase fallback', () => {
      const component = create();
      const failure = new Error('request failed');
      postAsAnonymous.mockReturnValue(throwError(() => failure));

      component.resetPassword();

      expect(signingWith(component)).toBeUndefined();
      expect(logEvent).toHaveBeenCalledWith(
        'FailedToSendPasswordResetEmail',
        undefined,
      );
      expect(logError).toHaveBeenCalledWith(
        failure,
        'Failed to send password reset email',
        { report: true },
      );
      expect(firebaseAuthMocks.sendPasswordResetEmail).not.toHaveBeenCalled();
    });
  });

  describe('email sign-in link requests', () => {
    let baseElement: HTMLBaseElement | undefined;

    afterEach(() => {
      baseElement?.remove();
      baseElement = undefined;
    });

    function setAppBase(href: string): void {
      baseElement = document.createElement('base');
      baseElement.href = href;
      document.head.prepend(baseElement);
      // The shared Ionic test setup fixes baseURI instead of following the DOM.
      vi.spyOn(document, 'baseURI', 'get').mockReturnValue(baseElement.href);
    }

    function setEmail(component: EmailLoginFormComponent, email: string): void {
      (component as unknown as { email: { set(value: string): void } }).email.set(
        email,
      );
    }

    function signingWith(component: EmailLoginFormComponent): unknown {
      return (
        component as unknown as { signingWith: () => unknown }
      ).signingWith();
    }

    it('sends an anonymous request with trimmed email and same-origin returnUrl', () => {
      setAppBase('/');
      const component = create();
      setEmail(component, '  person@example.test  ');
      postAsAnonymous.mockReturnValue(NEVER);

      component.sendSignInLink();
      component.sendSignInLink();

      expect(postAsAnonymous).toHaveBeenCalledWith(
        'auth/request-email-sign-in-link',
        {
          email: 'person@example.test',
          returnUrl: new URL(
            '/sign-in-from-email-link',
            window.location.origin,
          ).toString(),
        },
      );
      expect(postAsAnonymous).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('emailForSignIn')).toBe(
        'person@example.test',
      );
      expect(signingWith(component)).toBe('emailLink');
      expect(firebaseAuthMocks.sendSignInLinkToEmail).not.toHaveBeenCalled();
    });

    it('preserves a safe returnTo query param under the application base path', () => {
      setAppBase('/app/');
      const component = create();
      fixture.componentRef.setInput('returnTo', '/dashboard?tab=activity');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.sendSignInLink();

      const expectedUrl = new URL(
        '/app/sign-in-from-email-link',
        window.location.origin,
      );
      expectedUrl.searchParams.set('returnTo', '/dashboard?tab=activity');
      expect(postAsAnonymous).toHaveBeenCalledExactlyOnceWith(
        'auth/request-email-sign-in-link',
        {
          email: 'person@example.test',
          returnUrl: expectedUrl.toString(),
        },
      );
    });

    it('omits returnTo when returnTo attempts an open redirect', () => {
      const component = create();
      fixture.componentRef.setInput('returnTo', '#//evil.example/collect');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.sendSignInLink();

      expect(postAsAnonymous).toHaveBeenCalledExactlyOnceWith(
        'auth/request-email-sign-in-link',
        {
          email: 'person@example.test',
          returnUrl: new URL(
            '/sign-in-from-email-link',
            window.location.origin,
          ).toString(),
        },
      );
    });

    it.each([
      ['for cross-origin assets', () => 'https://assets.example.test/static/'],
      ['a same-origin blob URL', () => `blob:${window.location.origin}/fixture`],
      [
        'configured with a username',
        () => {
          const base = new URL('/app/', window.location.origin);
          base.username = 'fixture';
          return base.href;
        },
      ],
      [
        'configured with a password',
        () => {
          const base = new URL('/app/', window.location.origin);
          base.password = 'fixture';
          return base.href;
        },
      ],
    ])('uses the page origin when the base URL is %s', (_description, href) => {
      setAppBase(href());
      const component = create();
      fixture.componentRef.setInput('returnTo', '/home');
      setEmail(component, 'person@example.test');
      postAsAnonymous.mockReturnValue(NEVER);

      component.sendSignInLink();

      const expectedUrl = new URL(
        '/sign-in-from-email-link',
        window.location.origin,
      );
      expectedUrl.searchParams.set('returnTo', '/home');
      expect(postAsAnonymous).toHaveBeenCalledExactlyOnceWith(
        'auth/request-email-sign-in-link',
        {
          email: 'person@example.test',
          returnUrl: expectedUrl.toString(),
        },
      );
    });

    it('clears busy state and shows a success toast', () => {
      const component = create();
      setEmail(component, 'person@example.test');
      const present = vi.fn().mockResolvedValue(undefined);
      toastCreate.mockResolvedValue({ present });

      component.sendSignInLink();

      expect(signingWith(component)).toBeUndefined();
      expect(toastCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('person@example.test'),
        }),
      );
    });

    it('clears busy state and reports request errors without Firebase fallback', () => {
      const component = create();
      setEmail(component, 'person@example.test');
      const failure = new Error('request failed');
      postAsAnonymous.mockReturnValue(throwError(() => failure));

      component.sendSignInLink();

      expect(signingWith(component)).toBeUndefined();
      expect(logEvent).toHaveBeenCalledWith(
        'FailedToSendSignInLinkToEmail',
        undefined,
      );
      expect(logError).toHaveBeenCalledWith(
        failure,
        'Failed to send sign in link to email',
        { report: true },
      );
      expect(firebaseAuthMocks.sendSignInLinkToEmail).not.toHaveBeenCalled();
    });
  });

  it('defaults to sign-in when no remembered email exists', () => {
    expect(selectedMode(create())).toBe('in');
  });

  it('pre-fills the remembered email from localStorage', () => {
    localStorage.setItem('emailForSignIn', 'person@example.com');

    const component = create();

    expect((component as unknown as { email: () => string }).email()).toBe(
      'person@example.com',
    );
    expect(selectedMode(component)).toBe('in');
  });

  it('uses an explicit initial sign-in mode', () => {
    expect(selectedMode(create('sign-in'))).toBe('in');
  });

  it('uses an explicit initial sign-up mode even with a remembered email', () => {
    localStorage.setItem('emailForSignIn', 'person@example.com');

    expect(selectedMode(create('sign-up'))).toBe('up');
  });

  it('allows the user to switch modes after initialization', () => {
    const component = create('sign-in');
    const sign = (
      component as unknown as { sign: { set(value: 'in' | 'up'): void } }
    ).sign;
    sign.set('up');

    expect(selectedMode(component)).toBe('up');
  });

  it('does not log "can not set focus to undefined input" when the mode changes or the page is entered', () => {
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      const component = create();
      component.signChanged();
      component.ionViewDidEnter();
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });

  it('does not log when sign-up finds the required company name missing', async () => {
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const alertSpy = vi.fn();
    vi.stubGlobal('alert', alertSpy);
    try {
      const component = create();
      const fields = component as unknown as Record<
        'email' | 'firstName' | 'lastName',
        { set(value: string): void }
      >;
      fields.email.set('a@example.test');
      fields.firstName.set('A');
      fields.lastName.set('B');
      (component.appInfo as { requiredSpaceType?: string }).requiredSpaceType =
        'company';
      await component.signUp();
      expect(alertSpy).toHaveBeenCalledWith(
        'Company title is a required field',
      );
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  describe('rendered flows', () => {
    const emailAlreadyInUse = Object.assign(new Error('exists'), {
      code: 'auth/email-already-in-use',
    });

    function el(): HTMLElement {
      return fixture.nativeElement as HTMLElement;
    }

    function type(
      component: EmailLoginFormComponent,
      values: Partial<
        Record<'email' | 'password' | 'firstName' | 'lastName', string>
      >,
    ): void {
      const fields = component as unknown as Record<
        string,
        { set(value: string): void }
      >;
      for (const [name, value] of Object.entries(values)) {
        fields[name].set(value);
      }
      fixture.detectChanges();
    }

    function actionButton(text: string): HTMLElement {
      const buttons = Array.from(
        el().querySelectorAll<HTMLElement>('ion-button'),
      );
      // happy-dom reports empty textContent for these custom elements, so match on the markup.
      const found = buttons.find((b) => b.innerHTML.includes(text));
      if (!found) {
        throw new Error('no action button: ' + text);
      }
      return found;
    }

    async function settle(): Promise<void> {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    }

    it('shows the password sign-in form by default, not the sign-up form', () => {
      create();

      expect(el().querySelector('ion-input[type=password]')).not.toBeNull();
      expect(el().querySelector('ion-input[name=first_name]')).toBeNull();
      expect(actionButton('Sign in')).toBeTruthy();
    });

    it('signs a returning user in with the typed email and password', async () => {
      const credential = { user: { getIdToken: vi.fn() } };
      firebaseAuthMocks.signInWithEmailAndPassword.mockResolvedValue(
        credential,
      );
      const component = create();
      const loggedIn = vi.fn();
      component.loggedIn.subscribe(loggedIn);
      type(component, { email: ' back@example.test ', password: 'secret-pw' });

      actionButton('Sign in').click();
      await settle();

      expect(firebaseAuthMocks.signInWithEmailAndPassword).toHaveBeenCalledWith(
        expect.anything(),
        'back@example.test',
        'secret-pw',
      );
      expect(
        firebaseAuthMocks.createUserWithEmailAndPassword,
      ).not.toHaveBeenCalled();
      expect(loggedIn).toHaveBeenCalledWith(credential);
      expect(logError).not.toHaveBeenCalled();
    });

    describe('sign-up tab', () => {
      function openSignUp(): EmailLoginFormComponent {
        const component = create('sign-up');
        type(component, {
          email: 'person@example.test',
          firstName: 'Pat',
          lastName: 'Person',
        });
        return component;
      }

      it('creates a new account and leaves its one init_user_record to SneatUserService', async () => {
        const getIdToken = vi.fn().mockResolvedValue('id-token');
        const credential = { user: { uid: 'new-uid', getIdToken } };
        firebaseAuthMocks.createUserWithEmailAndPassword.mockResolvedValue(
          credential,
        );
        const component = openSignUp();
        const loggedIn = vi.fn();
        component.loggedIn.subscribe(loggedIn);

        actionButton('Sign up').click();
        await settle();

        expect(
          firebaseAuthMocks.createUserWithEmailAndPassword,
        ).toHaveBeenCalledWith(
          expect.anything(),
          'person@example.test',
          'test-id',
        );
        expect(expectEmailSignUp).toHaveBeenCalledExactlyOnceWith({
          authProvider: 'password',
          email: 'person@example.test',
          ianaTimezone: expect.any(String),
          names: { firstName: 'Pat', lastName: 'Person' },
          space: undefined,
        });
        // Handed over before the account exists: the service may see the
        // record missing before this form resumes after account creation.
        expect(expectEmailSignUp.mock.invocationCallOrder[0]).toBeLessThan(
          firebaseAuthMocks.createUserWithEmailAndPassword.mock
            .invocationCallOrder[0],
        );
        expect(post).not.toHaveBeenCalled();
        expect(withdrawSignUp).not.toHaveBeenCalled();
        // The account is reported once the API can authenticate as it.
        // Tagged with its account, so the user service can drop it later.
        expect(setApiAuthToken).toHaveBeenCalledExactlyOnceWith(
          'id-token',
          'new-uid',
        );
        expect(accountCreated).toHaveBeenCalledExactlyOnceWith('new-uid');
        expect(setApiAuthToken.mock.invocationCallOrder[0]).toBeLessThan(
          accountCreated.mock.invocationCallOrder[0],
        );
        expect(loggedIn).toHaveBeenCalledWith(credential);
        expect(selectedMode(component)).toBe('up');
        expect(el().querySelector('.existing-account-hint')).toBeNull();
        expect(logError).not.toHaveBeenCalled();
      });

      it('switches to sign-in, keeps the email and explains, when the account already exists', async () => {
        firebaseAuthMocks.createUserWithEmailAndPassword.mockRejectedValue(
          emailAlreadyInUse,
        );
        const alertSpy = vi.fn();
        vi.stubGlobal('alert', alertSpy);
        try {
          const component = openSignUp();

          actionButton('Sign up').click();
          await settle();

          expect(selectedMode(component)).toBe('in');
          expect(
            (component as unknown as { email: () => string }).email(),
          ).toBe('person@example.test');
          expect(el().querySelector('ion-input[type=password]')).not.toBeNull();
          expect(
            el().querySelector('.existing-account-hint')?.textContent,
          ).toContain('already has an account');
          expect(logError).not.toHaveBeenCalled();
          expect(logEvent).toHaveBeenCalledTimes(1);
          expect(logEvent).toHaveBeenCalledWith('SignUpEmailAlreadyInUse');
          expect(toastCreate).not.toHaveBeenCalled();
          expect(alertSpy).not.toHaveBeenCalled();
          expect(withdrawSignUp).toHaveBeenCalledOnce();
          expect(accountCreated).not.toHaveBeenCalled();
          expect(post).not.toHaveBeenCalled();
          expect(localStorage.getItem('emailForSignIn')).toBe(
            'person@example.test',
          );
          expect(
            (
              component as unknown as { signingWith: () => unknown }
            ).signingWith(),
          ).toBeUndefined();
        } finally {
          vi.unstubAllGlobals();
        }
      });

      it('clears the hint once the user signs in', async () => {
        firebaseAuthMocks.createUserWithEmailAndPassword.mockRejectedValue(
          emailAlreadyInUse,
        );
        firebaseAuthMocks.signInWithEmailAndPassword.mockResolvedValue({});
        const component = openSignUp();
        actionButton('Sign up').click();
        await settle();
        type(component, { password: 'secret-pw' });

        actionButton('Sign in').click();
        await settle();

        expect(el().querySelector('.existing-account-hint')).toBeNull();
      });

      it('drops the hint when the user goes back to the sign-up tab', async () => {
        firebaseAuthMocks.createUserWithEmailAndPassword.mockRejectedValue(
          emailAlreadyInUse,
        );
        const component = openSignUp();
        actionButton('Sign up').click();
        await settle();
        expect(el().querySelector('.existing-account-hint')).not.toBeNull();
        const sign = (
          component as unknown as { sign: { set(v: 'in' | 'up'): void } }
        ).sign;

        sign.set('in');
        component.signChanged();
        fixture.detectChanges();
        expect(el().querySelector('.existing-account-hint')).not.toBeNull();

        sign.set('up');
        component.signChanged();
        fixture.detectChanges();
        expect(el().querySelector('.existing-account-hint')).toBeNull();
      });

      it('withdraws the sign-up when the new account token cannot be read', async () => {
        const failure = Object.assign(new Error('offline'), {
          code: 'auth/network-request-failed',
        });
        const credential = {
          user: { uid: 'new-uid', getIdToken: vi.fn().mockRejectedValue(failure) },
        };
        firebaseAuthMocks.createUserWithEmailAndPassword.mockResolvedValue(
          credential,
        );
        const component = openSignUp();
        const loggedIn = vi.fn();
        component.loggedIn.subscribe(loggedIn);

        actionButton('Sign up').click();
        await settle();

        expect(withdrawSignUp).toHaveBeenCalledOnce();
        expect(accountCreated).not.toHaveBeenCalled();
        expect(setApiAuthToken).not.toHaveBeenCalled();
        expect(loggedIn).not.toHaveBeenCalled();
        expect(logEvent).toHaveBeenCalledWith(
          'FirebaseGetIdTokenFailed',
          undefined,
        );
      });

      it("does not give another account the new account's token or sign-in", async () => {
        const credential = {
          user: {
            uid: 'new-uid',
            getIdToken: vi.fn().mockResolvedValue('id-token'),
          },
        };
        firebaseAuthMocks.createUserWithEmailAndPassword.mockResolvedValue(
          credential,
        );
        firebaseAuth.currentUser = { uid: 'other-uid' };
        const component = openSignUp();
        const loggedIn = vi.fn();
        component.loggedIn.subscribe(loggedIn);

        actionButton('Sign up').click();
        await settle();

        expect(setApiAuthToken).not.toHaveBeenCalled();
        expect(loggedIn).not.toHaveBeenCalled();
        expect(withdrawSignUp).toHaveBeenCalledOnce();
        expect(accountCreated).not.toHaveBeenCalled();
        expect(
          (component as unknown as { signingWith: () => unknown }).signingWith(),
        ).toBeUndefined();
      });

      it('still reports other sign-up failures as errors', async () => {
        const failure = Object.assign(new Error('weak'), {
          code: 'auth/weak-password',
        });
        firebaseAuthMocks.createUserWithEmailAndPassword.mockRejectedValue(
          failure,
        );
        const component = openSignUp();

        actionButton('Sign up').click();
        await settle();

        expect(selectedMode(component)).toBe('up');
        expect(withdrawSignUp).toHaveBeenCalledOnce();
        expect(logEvent).not.toHaveBeenCalledWith('SignUpEmailAlreadyInUse');
        expect(logEvent).toHaveBeenCalledWith(
          'FailedToSignUpWithEmail',
          undefined,
        );
        expect(logError).toHaveBeenCalledWith(
          failure,
          'Failed to sign up with email',
          { report: false },
        );
      });
    });
  });
});

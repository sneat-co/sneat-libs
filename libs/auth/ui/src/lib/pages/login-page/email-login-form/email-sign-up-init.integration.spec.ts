import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular';
import { Firestore } from 'firebase/firestore';
import { NEVER, of, Subject } from 'rxjs';
import { SneatApiService } from '@sneat/api';
import {
  ISneatAuthState,
  ISneatUserState,
  SneatAuthStateService,
  SneatUserService,
  userRecordReadinessTimeoutMs,
} from '@sneat/auth-core';
import {
  AnalyticsService,
  APP_INFO,
  ErrorLogger,
  SNEAT_FIREBASE_AUTH,
  SneatUrlOperationBlocker,
} from '@sneat/core';
import { RandomIdService } from '@sneat/random';
import { EmailLoginFormComponent } from './email-login-form.component';

const firebaseAuthMocks = vi.hoisted(() => ({
  createUserWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(),
}));

vi.mock('firebase/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/auth')>()),
  ...firebaseAuthMocks,
}));

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(() => ({ id: 'users' })),
  doc: vi.fn((_collection: unknown, id: string) => ({ id })),
  onSnapshot: vi.fn(),
  runTransaction: vi.fn(),
}));

/**
 * The email sign-up form and SneatUserService together: one init_user_record
 * POST per sign-up, carrying the names and Space the user typed, whichever of
 * the form and the user-record listener gets there first.
 */
describe('email sign-up initializes the user record once', () => {
  type Watcher = { next: (snapshot: unknown) => void };
  const uid = 'new-uid';
  const email = 'pat@example.test';
  const missing = {
    ref: { id: uid },
    exists: () => false,
    data: () => undefined,
  };
  const persisted = {
    ref: { id: uid },
    exists: () => true,
    data: () => ({ title: 'Pat Person' }),
  };
  const expectedRequest = {
    authProvider: 'password',
    email,
    ianaTimezone: expect.any(String),
    names: { firstName: 'Pat', lastName: 'Person' },
    space: { type: 'company', title: 'Pat Ltd' },
  };
  const authUser = {
    uid,
    email,
    emailVerified: false,
    isAnonymous: false,
    providerId: 'firebase',
    providerData: [{ providerId: 'password', email }],
  };

  let authState$: Subject<ISneatAuthState>;
  let watchers: Watcher[];
  let post: ReturnType<typeof vi.fn>;
  let setApiAuthToken: ReturnType<typeof vi.fn>;
  let states: ISneatUserState[];

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.removeItem('emailForSignIn');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('', { status: 404 }),
    );
    const { onSnapshot, runTransaction } = await import('firebase/firestore');
    watchers = [];
    vi.mocked(onSnapshot).mockImplementation(((_ref, observer) => {
      watchers.push(observer as Watcher);
      return vi.fn();
    }) as never);
    vi.mocked(runTransaction).mockImplementation(
      (() => new Promise(() => undefined)) as never,
    );
    firebaseAuthMocks.sendEmailVerification.mockResolvedValue(undefined);
    authState$ = new Subject<ISneatAuthState>();
    post = vi.fn(() => of({ id: uid }));
    setApiAuthToken = vi.fn();

    await TestBed.configureTestingModule({
      imports: [EmailLoginFormComponent],
      providers: [
        {
          provide: APP_INFO,
          useValue: {
            appId: 'test',
            appTitle: 'Test',
            requiredSpaceType: 'company',
          },
        },
        { provide: AnalyticsService, useValue: { logEvent: vi.fn() } },
        {
          provide: ErrorLogger,
          useValue: { logError: vi.fn(), logErrorHandler: () => vi.fn() },
        },
        { provide: ToastController, useValue: { create: vi.fn() } },
        { provide: SNEAT_FIREBASE_AUTH, useValue: { currentUser: { uid } } },
        { provide: RandomIdService, useValue: { newRandomId: () => 'pw' } },
        {
          provide: SneatApiService,
          useValue: {
            post,
            postAsAnonymous: vi.fn(),
            setApiAuthToken,
          },
        },
        { provide: Firestore, useValue: { type: 'firestore' } },
        {
          provide: SneatAuthStateService,
          useValue: { authState: authState$.asObservable(), authStatus: NEVER },
        },
        {
          provide: SneatUrlOperationBlocker,
          useValue: { isBlocked: () => false },
        },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    })
      .overrideComponent(EmailLoginFormComponent, {
        set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
    states = [];
    TestBed.inject(SneatUserService).userState.subscribe((s) => states.push(s));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.removeItem('emailForSignIn');
  });

  function fillSignUpForm(): EmailLoginFormComponent {
    const fixture = TestBed.createComponent(EmailLoginFormComponent);
    fixture.componentRef.setInput('initialMode', 'sign-up');
    fixture.detectChanges();
    const fields = fixture.componentInstance as unknown as Record<
      string,
      { set(value: string): void }
    >;
    fields['email'].set(email);
    fields['firstName'].set('Pat');
    fields['lastName'].set('Person');
    fields['spaceTitle'].set('Pat Ltd');
    return fixture.componentInstance;
  }

  /** What Firebase does inside createUserWithEmailAndPassword: it notifies
   * auth listeners of the new user before the returned promise resolves. */
  function signInNewUser(): void {
    authState$.next({ status: 'authenticated', user: authUser as never });
  }

  const credential = {
    user: { uid, getIdToken: () => Promise.resolve('id-token') },
  };
  const initPosts = () =>
    post.mock.calls.filter(([path]) => path === 'users/init_user_record');

  /** One POST, with the typed names and Space, sent once the API has the
   * new account's token (on the login route only the form provides it). */
  function expectOneFullInitAfterToken(): void {
    expect(initPosts()).toEqual([['users/init_user_record', expectedRequest]]);
    expect(setApiAuthToken).toHaveBeenCalledWith('id-token', uid);
    expect(setApiAuthToken.mock.invocationCallOrder[0]).toBeLessThan(
      post.mock.invocationCallOrder[0],
    );
  }

  it('when the listener sees the record missing after the form resumes', async () => {
    firebaseAuthMocks.createUserWithEmailAndPassword.mockImplementation(
      async () => {
        signInNewUser();
        return credential;
      },
    );
    const form = fillSignUpForm();
    const loggedIn = vi.fn();
    form.loggedIn.subscribe(loggedIn);

    await form.signUp();
    await vi.advanceTimersByTimeAsync(100);
    watchers[0].next(missing);
    await vi.advanceTimersByTimeAsync(0);

    expect(loggedIn).toHaveBeenCalledWith(credential);
    expectOneFullInitAfterToken();
  });

  it('when the listener sees the record missing before the form resumes', async () => {
    firebaseAuthMocks.createUserWithEmailAndPassword.mockImplementation(
      async () => {
        signInNewUser();
        await vi.advanceTimersByTimeAsync(100);
        watchers[0].next(missing);
        // Held: no request before the form reports the account.
        expect(post).not.toHaveBeenCalled();
        return credential;
      },
    );
    const form = fillSignUpForm();

    await form.signUp();
    await vi.advanceTimersByTimeAsync(0);

    expectOneFullInitAfterToken();
  });

  it('and becomes ready once the listener delivers the record', async () => {
    firebaseAuthMocks.createUserWithEmailAndPassword.mockImplementation(
      async () => {
        signInNewUser();
        return credential;
      },
    );
    await fillSignUpForm().signUp();
    await vi.advanceTimersByTimeAsync(100);
    watchers[0].next(missing);
    watchers[0].next(persisted);

    expect(states.at(-1)?.userRecordStatus).toBe('ready');
    expect(initPosts()).toHaveLength(1);
  });

  it('and Retry sends the names and Space again after the bounded wait fails', async () => {
    const { runTransaction } = await import('firebase/firestore');
    vi.mocked(runTransaction).mockImplementation((async (_db, update) =>
      update({ get: async () => missing } as never)) as never);
    firebaseAuthMocks.createUserWithEmailAndPassword.mockImplementation(
      async () => {
        signInNewUser();
        return credential;
      },
    );
    await fillSignUpForm().signUp();
    await vi.advanceTimersByTimeAsync(100);
    watchers[0].next(missing);
    await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
    expect(states.at(-1)?.userRecordStatus).toBe('failed');

    TestBed.inject(SneatUserService).retryUserRecordInitialization();
    await vi.advanceTimersByTimeAsync(100);
    watchers[1].next(missing);

    expect(initPosts()).toEqual([
      ['users/init_user_record', expectedRequest],
      ['users/init_user_record', expectedRequest],
    ]);
  });
});

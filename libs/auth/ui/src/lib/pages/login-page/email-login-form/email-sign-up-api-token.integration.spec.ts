import { provideHttpClient, withXhr } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular';
import { Firestore } from 'firebase/firestore';
import { NEVER, Subject } from 'rxjs';
import { DefaultSneatAppApiBaseUrl } from '@sneat/api';
import {
  ISneatAuthState,
  ISneatUserState,
  SneatAuthStateService,
  SneatUserService,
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
 * The email sign-up form, SneatUserService and the real API client together,
 * on the public login route where no API auth adapter runs: the token the
 * form set for one account must not authenticate the next account's requests.
 */
describe("email sign-up's API token stays with its account", () => {
  type Watcher = { next: (snapshot: unknown) => void };
  const initUrl = `${DefaultSneatAppApiBaseUrl}users/init_user_record`;
  const missing = (uid: string) => ({
    ref: { id: uid },
    exists: () => false,
    data: () => undefined,
  });
  const persisted = (uid: string) => ({
    ref: { id: uid },
    exists: () => true,
    data: () => ({ title: uid }),
  });
  const authUser = (uid: string, email: string) => ({
    uid,
    email,
    emailVerified: false,
    isAnonymous: false,
    providerId: 'firebase',
    providerData: [{ providerId: 'password', email }],
  });
  const accountA = authUser('account-a', 'a@example.test');
  const accountB = authUser('account-b', 'b@example.test');

  let authState$: Subject<ISneatAuthState>;
  let watchers: Watcher[];
  let firebaseAuth: { currentUser: { uid: string } | null };
  let http: HttpTestingController;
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
    firebaseAuth = { currentUser: null };

    await TestBed.configureTestingModule({
      imports: [EmailLoginFormComponent],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        {
          provide: APP_INFO,
          useValue: { appId: 'test', appTitle: 'Test' },
        },
        { provide: AnalyticsService, useValue: { logEvent: vi.fn() } },
        {
          provide: ErrorLogger,
          useValue: { logError: vi.fn(), logErrorHandler: () => vi.fn() },
        },
        { provide: ToastController, useValue: { create: vi.fn() } },
        { provide: SNEAT_FIREBASE_AUTH, useValue: firebaseAuth },
        { provide: RandomIdService, useValue: { newRandomId: () => 'pw' } },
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
    http = TestBed.inject(HttpTestingController);
    states = [];
    TestBed.inject(SneatUserService).userState.subscribe((s) => states.push(s));
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.removeItem('emailForSignIn');
  });

  /** Account A signs up with the form, which sets A's token for the API. */
  async function signUpAccountA(): Promise<void> {
    firebaseAuthMocks.createUserWithEmailAndPassword.mockImplementation(
      async () => {
        firebaseAuth.currentUser = { uid: accountA.uid };
        authState$.next({ status: 'authenticated', user: accountA as never });
        return {
          user: {
            uid: accountA.uid,
            getIdToken: () => Promise.resolve('token-a'),
          },
        };
      },
    );
    const fixture = TestBed.createComponent(EmailLoginFormComponent);
    fixture.componentRef.setInput('initialMode', 'sign-up');
    fixture.detectChanges();
    const fields = fixture.componentInstance as unknown as Record<
      string,
      { set(value: string): void }
    >;
    fields['email'].set(accountA.email);
    fields['firstName'].set('Ann');
    fields['lastName'].set('Able');
    await fixture.componentInstance.signUp();
    await vi.advanceTimersByTimeAsync(100);
    watchers[0].next(missing(accountA.uid));
    // A's own init goes out under A's token.
    const initA = http.expectOne(initUrl);
    expect(initA.request.headers.get('Authorization')).toBe('Bearer token-a');
    initA.flush({ id: accountA.uid });
    watchers[0].next(persisted(accountA.uid));
    expect(states.at(-1)?.userRecordStatus).toBe('ready');
  }

  it("B's init, after A signs out, goes out without A's token", async () => {
    await signUpAccountA();

    // A signs out; B signs in on the same public route by another method,
    // which sets no token of its own.
    firebaseAuth.currentUser = null;
    authState$.next({ status: 'notAuthenticated' });
    firebaseAuth.currentUser = { uid: accountB.uid };
    authState$.next({ status: 'authenticated', user: accountB as never });
    await vi.advanceTimersByTimeAsync(100);
    watchers[1].next(missing(accountB.uid));

    // No request at all rather than one authenticated as A; Retry is offered.
    http.expectNone(initUrl);
    expect(states.at(-1)?.user?.uid).toBe(accountB.uid);
    expect(states.at(-1)?.userRecordStatus).toBe('failed');
  });

  it("B's init, when B replaces A without a sign-out, goes out without A's token", async () => {
    await signUpAccountA();

    firebaseAuth.currentUser = { uid: accountB.uid };
    authState$.next({ status: 'authenticated', user: accountB as never });
    await vi.advanceTimersByTimeAsync(100);
    watchers[1].next(missing(accountB.uid));

    http.expectNone(initUrl);
    expect(states.at(-1)?.userRecordStatus).toBe('failed');
  });
});

import { TestBed } from '@angular/core/testing';
import {
  Firestore as AngularFirestore,
  CollectionReference,
} from 'firebase/firestore';
import { SneatApiService } from '@sneat/api';
import { ErrorLogger, SneatUrlOperationBlocker } from '@sneat/core';
import {
  SneatAuthStateService,
  ISneatAuthState,
} from '../sneat-auth-state-service';
import { UserRecordService } from './user-record.service';
import {
  SneatUserService,
  userRecordDirectReadAttempts,
  userRecordReadinessTimeoutMs,
} from './sneat-user.service';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { of, NEVER, Subject, firstValueFrom, throwError } from 'rxjs';

// Mock firestore functions
vi.mock('firebase/firestore', async () => {
  const actual = await vi.importActual('firebase/firestore');
  return {
    ...actual,
    collection: vi
      .fn()
      .mockReturnValue({ id: 'users' } as unknown as CollectionReference),
    doc: vi.fn(),
    onSnapshot: vi.fn(),
    // Pending by default, like a slow network: tests that read set their own.
    runTransaction: vi.fn(() => new Promise(() => undefined)),
  };
});

describe('SneatUserService', () => {
  let service: SneatUserService;
  let authStateSubject: Subject<ISneatAuthState>;
  let sneatApiServiceMock: {
    post: ReturnType<typeof vi.fn>;
    clearApiAuthTokenUnlessFor: ReturnType<typeof vi.fn>;
  };
  let userRecordServiceMock: { initUserRecord: ReturnType<typeof vi.fn> };
  let firestoreMock: Record<string, unknown>;
  let operationBlockerMock: { isBlocked: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    authStateSubject = new Subject<ISneatAuthState>();

    sneatApiServiceMock = {
      post: vi.fn().mockReturnValue(of(void 0)),
      clearApiAuthTokenUnlessFor: vi.fn(),
    };

    userRecordServiceMock = {
      initUserRecord: vi
        .fn()
        .mockReturnValue(of({ id: 'user123', title: 'Test User' })),
    };

    firestoreMock = {
      app: {},
      type: 'firestore',
    };
    operationBlockerMock = {
      isBlocked: vi.fn().mockReturnValue(false),
    };

    TestBed.configureTestingModule({
      providers: [
        SneatUserService,
        {
          provide: AngularFirestore,
          useValue: firestoreMock,
        },
        {
          provide: ErrorLogger,
          useValue: {
            logError: vi.fn(),
            logErrorHandler: vi.fn().mockReturnValue(() => undefined),
          },
        },
        {
          provide: SneatAuthStateService,
          useValue: {
            authState: authStateSubject.asObservable(),
          },
        },
        {
          provide: SneatApiService,
          useValue: sneatApiServiceMock,
        },
        {
          provide: UserRecordService,
          useValue: userRecordServiceMock,
        },
        {
          provide: SneatUrlOperationBlocker,
          useValue: operationBlockerMock,
        },
      ],
    });

    service = TestBed.inject(SneatUserService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should have currentUserID as undefined initially', () => {
    expect(service.currentUserID).toBeUndefined();
  });

  it('should call setUserCountry with correct parameters', async () => {
    const countryID = 'US';
    await firstValueFrom(service.setUserCountry(countryID));
    expect(sneatApiServiceMock.post).toHaveBeenCalledWith(
      'users/set_user_country',
      { countryID },
    );
  });

  it('watches a readable linked user record without changing currentUserID', async () => {
    const { doc, onSnapshot } = await import('firebase/firestore');
    vi.mocked(doc).mockReturnValue({ id: 'linked-user' } as never);
    vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
      observer.next({
        exists: () => true,
        data: () => ({ title: 'Linked user', avatarMedia: { mediaID: 'm1' } }),
      } as never);
      return vi.fn();
    }) as never);

    const record = await firstValueFrom(
      service.watchUserRecordByID('linked-user'),
    );

    expect(record?.avatarMedia?.mediaID).toBe('m1');
    expect(service.currentUserID).toBeUndefined();
  });

  it('does not watch linked user records when server requests are blocked', async () => {
    operationBlockerMock.isBlocked.mockReturnValue(true);
    const { onSnapshot } = await import('firebase/firestore');

    await expect(
      firstValueFrom(service.watchUserRecordByID('linked-user')),
    ).resolves.toBeNull();
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('should update currentUserID when user signs in', () => {
    const authState: ISneatAuthState = {
      status: 'authenticated',
      user: {
        uid: 'test-uid-123',
        email: 'test@example.com',
        emailVerified: true,
        displayName: 'Test User',
        providerId: 'google.com',
        isAnonymous: false,
        providerData: [],
        photoURL: null,
        phoneNumber: null,
      },
    };

    service.onUserSignedIn(authState);

    expect(service.currentUserID).toBe('test-uid-123');
  });

  it('does not start the user-record listener when server requests are blocked', async () => {
    vi.useFakeTimers();
    try {
      operationBlockerMock.isBlocked.mockImplementation(
        (operation) => operation === 'server-requests',
      );
      service.onUserSignedIn({
        status: 'authenticated',
        user: {
          uid: 'blocked-user',
          email: 'blocked@example.com',
          emailVerified: true,
          displayName: 'Blocked User',
          providerId: 'google.com',
          isAnonymous: false,
          providerData: [],
          photoURL: null,
          phoneNumber: null,
        },
      });

      await vi.advanceTimersByTimeAsync(100);

      const { onSnapshot } = await import('firebase/firestore');
      expect(onSnapshot).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('should not change currentUserID if uid is the same', () => {
    const authState: ISneatAuthState = {
      status: 'authenticated',
      user: {
        uid: 'test-uid-123',
        email: 'test@example.com',
        emailVerified: true,
        displayName: 'Test User',
        providerId: 'google.com',
        isAnonymous: false,
        providerData: [],
        photoURL: null,
        phoneNumber: null,
      },
    };

    service.onUserSignedIn(authState);
    const firstUserID = service.currentUserID;

    service.onUserSignedIn(authState); // Second call with same uid

    expect(service.currentUserID).toBe(firstUserID);
    expect(service.currentUserID).toBe('test-uid-123');
  });

  it('waits for the persisted snapshot after init API success', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      let watcher: { next: (snapshot: unknown) => void } | undefined;
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watcher = observer as typeof watcher;
        return vi.fn();
      }) as never);
      userRecordServiceMock.initUserRecord.mockReturnValue(
        of({ id: 'buyer', title: 'Buyer' }),
      );
      const states: import('./sneat-user.service').ISneatUserState[] = [];
      service.userState.subscribe((state) => states.push(state));

      authStateSubject.next({
        status: 'authenticated',
        user: { uid: 'buyer', isAnonymous: false } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      watcher?.next({
        ref: { id: 'buyer' },
        exists: () => false,
        data: () => undefined,
      });

      expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledOnce();
      expect(states.at(-1)).toMatchObject({
        user: { uid: 'buyer' },
        record: { title: 'buyer' },
        userRecordStatus: 'loading',
      });
      watcher?.next({
        ref: { id: 'buyer' },
        exists: () => true,
        data: () => ({ title: 'Persisted buyer' }),
      });
      expect(states.at(-1)).toMatchObject({
        record: { title: 'Persisted buyer' },
        userRecordStatus: 'ready',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  describe('bounded wait for the persisted record after init', () => {
    type Watcher = {
      next: (snapshot: unknown) => void;
      error: (error: unknown) => void;
    };
    const missing = { ref: { id: 'buyer' }, exists: () => false, data: () => undefined };
    const persisted = (title: string) => ({
      ref: { id: 'buyer' },
      exists: () => true,
      data: () => ({ title }),
    });

    beforeEach(async () => {
      const { runTransaction } = await import('firebase/firestore');
      vi.mocked(runTransaction).mockReset();
      vi.mocked(runTransaction).mockImplementation(
        (() => new Promise(() => undefined)) as never,
      );
    });

    const errorLogger = () =>
      TestBed.inject(ErrorLogger) as unknown as {
        logError: ReturnType<typeof vi.fn>;
      };

    async function signInAndAcknowledgeInit() {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer', firestore: {} } as never);
      const watchers: Watcher[] = [];
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watchers.push(observer as Watcher);
        return vi.fn();
      }) as never);
      userRecordServiceMock.initUserRecord.mockReturnValue(
        of({ id: 'buyer', title: 'Buyer' }),
      );
      const states: import('./sneat-user.service').ISneatUserState[] = [];
      service.userState.subscribe((state) => states.push(state));
      authStateSubject.next({
        status: 'authenticated',
        user: { uid: 'buyer', isAnonymous: false } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      // The listener reports the record missing; the service calls init, which succeeds.
      watchers[0].next(missing);
      expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledOnce();
      expect(states.at(-1)?.userRecordStatus).toBe('loading');
      return { watchers, states };
    }

    it('reads the record directly when the listener never delivers it', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        const get = vi.fn(async () => persisted('Read directly'));
        vi.mocked(runTransaction).mockImplementation((async (_db, update) =>
          update({ get } as never)) as never);
        const { watchers, states } = await signInAndAcknowledgeInit();

        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
        expect(runTransaction).not.toHaveBeenCalled();
        expect(states.at(-1)?.userRecordStatus).toBe('loading');

        await vi.advanceTimersByTimeAsync(1);
        expect(runTransaction).toHaveBeenCalledOnce();
        expect(vi.mocked(runTransaction).mock.calls[0][0]).toBe(firestoreMock);
        expect(get).toHaveBeenCalledWith({ id: 'buyer', firestore: {} });
        expect(states.at(-1)).toMatchObject({
          record: { title: 'Read directly' },
          userRecordStatus: 'ready',
        });

        // A stale "missing" snapshot from the lagging listener must not undo readiness.
        watchers[0].next(missing);
        expect(states.at(-1)).toMatchObject({
          record: { title: 'Read directly' },
          userRecordStatus: 'ready',
        });
        expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledOnce();

        // Later updates the listener does deliver still apply.
        watchers[0].next(persisted('Renamed'));
        expect(states.at(-1)).toMatchObject({
          record: { title: 'Renamed' },
          userRecordStatus: 'ready',
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('carries the latest same-account auth state into a directly read record', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        vi.mocked(runTransaction).mockImplementation((async (_db, update) =>
          update({ get: async () => persisted('Read directly') } as never)) as never);
        const { states } = await signInAndAcknowledgeInit();
        // e.g. a linked provider updates the display name; no listener snapshot follows.
        authStateSubject.next({
          status: 'authenticated',
          user: { uid: 'buyer', isAnonymous: false, displayName: 'Buyer B.' } as never,
        });
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(states.at(-1)).toMatchObject({
          user: { uid: 'buyer', displayName: 'Buyer B.' },
          record: { title: 'Read directly' },
          userRecordStatus: 'ready',
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not read directly when the listener delivers the record in time', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        const { watchers, states } = await signInAndAcknowledgeInit();
        watchers[0].next(persisted('Persisted buyer'));
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        expect(runTransaction).not.toHaveBeenCalled();
        expect(states.at(-1)).toMatchObject({
          record: { title: 'Persisted buyer' },
          userRecordStatus: 'ready',
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('fails when the direct read finds no record, and Retry initializes again', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        vi.mocked(runTransaction)
          .mockImplementationOnce((async (_db, update) =>
            update({ get: async () => missing } as never)) as never)
          .mockImplementationOnce((async (_db, update) =>
            update({ get: async () => persisted('Second try') } as never)) as never);
        const { watchers, states } = await signInAndAcknowledgeInit();

        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        expect(errorLogger().logError).toHaveBeenCalledWith(
          expect.any(Error),
          'User record not ready after init',
        );

        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        expect(watchers).toHaveLength(2);
        watchers[1].next(missing);
        // The acknowledgement was forgotten, so Retry calls init again...
        expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledTimes(2);
        expect(states.at(-1)?.userRecordStatus).toBe('loading');
        // ...and its acknowledgement is bounded again.
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(runTransaction).toHaveBeenCalledTimes(2);
        expect(states.at(-1)).toMatchObject({
          record: { title: 'Second try' },
          userRecordStatus: 'ready',
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps waiting while direct reads error, then fails after the last attempt', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        const offline = new Error('offline');
        vi.mocked(runTransaction).mockRejectedValue(offline);
        const { states } = await signInAndAcknowledgeInit();
        for (let i = 1; i < userRecordDirectReadAttempts; i++) {
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(runTransaction).toHaveBeenCalledTimes(i);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
        }
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(runTransaction).toHaveBeenCalledTimes(userRecordDirectReadAttempts);
        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        expect(errorLogger().logError).toHaveBeenCalledWith(
          offline,
          'User record not ready after init',
        );
        expect(vi.mocked(runTransaction).mock.calls[0][2]).toEqual({
          maxAttempts: 1,
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('becomes ready when a direct read succeeds after an error', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        vi.mocked(runTransaction)
          .mockRejectedValueOnce(new Error('offline'))
          .mockImplementationOnce((async (_db, update) =>
            update({ get: async () => persisted('Back online') } as never)) as never);
        const { states } = await signInAndAcknowledgeInit();
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        expect(states.at(-1)).toMatchObject({
          record: { title: 'Back online' },
          userRecordStatus: 'ready',
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('lets the listener win over a direct read still in flight', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        let resolveRead: (snapshot: unknown) => void = () => undefined;
        vi.mocked(runTransaction).mockImplementation(
          (() => new Promise((resolve) => (resolveRead = resolve))) as never,
        );
        const { watchers, states } = await signInAndAcknowledgeInit();
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        watchers[0].next(persisted('From listener'));
        resolveRead(missing);
        await vi.advanceTimersByTimeAsync(0);
        expect(states.at(-1)).toMatchObject({
          record: { title: 'From listener' },
          userRecordStatus: 'ready',
        });
        expect(errorLogger().logError).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('re-initializes on Retry after the listener errors post-acknowledgement', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        const { watchers, states } = await signInAndAcknowledgeInit();
        watchers[0].error(new Error('listen failed'));
        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        // The failed listener's bound is gone with it.
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(runTransaction).not.toHaveBeenCalled();

        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing);
        expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledTimes(2);
        expect(states.at(-1)?.userRecordStatus).toBe('loading');
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(runTransaction).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not arm the bound for an init reply that arrives after the listener failed', async () => {
      vi.useFakeTimers();
      try {
        const { doc, onSnapshot, runTransaction } = await import(
          'firebase/firestore'
        );
        vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
        const watchers: Watcher[] = [];
        vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
          watchers.push(observer as Watcher);
          return vi.fn();
        }) as never);
        const reply = new Subject<{ id: string; title: string }>();
        userRecordServiceMock.initUserRecord.mockReturnValue(reply);
        const states: import('./sneat-user.service').ISneatUserState[] = [];
        service.userState.subscribe((state) => states.push(state));
        authStateSubject.next({
          status: 'authenticated',
          user: { uid: 'buyer', isAnonymous: false } as never,
        });
        await vi.advanceTimersByTimeAsync(100);
        watchers[0].next(missing);
        watchers[0].error(new Error('listen failed'));
        reply.next({ id: 'buyer', title: 'Buyer' });
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        expect(runTransaction).not.toHaveBeenCalled();
        expect(states.at(-1)?.userRecordStatus).toBe('failed');
      } finally {
        vi.useRealTimers();
      }
    });

    it('ignores a direct read from before Retry', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        let resolveRead: (snapshot: unknown) => void = () => undefined;
        vi.mocked(runTransaction).mockImplementation(
          (() => new Promise((resolve) => (resolveRead = resolve))) as never,
        );
        const { watchers, states } = await signInAndAcknowledgeInit();
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(runTransaction).toHaveBeenCalledOnce();
        const staleRead = resolveRead;
        watchers[0].error(new Error('listen failed'));
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing);
        expect(states.at(-1)?.userRecordStatus).toBe('loading');
        // The old read finding no record must not fail the new attempt.
        staleRead(missing);
        await vi.advanceTimersByTimeAsync(0);
        expect(states.at(-1)?.userRecordStatus).toBe('loading');
        expect(errorLogger().logError).not.toHaveBeenCalledWith(
          expect.anything(),
          'User record not ready after init',
        );
      } finally {
        vi.useRealTimers();
      }
    });

    describe('Retry while the first init_user_record is still in flight', () => {
      async function failListenerWithInitInFlight() {
        const { doc, onSnapshot } = await import('firebase/firestore');
        vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
        const watchers: Watcher[] = [];
        vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
          watchers.push(observer as Watcher);
          return vi.fn();
        }) as never);
        const replies: Array<Subject<{ id: string; title: string }>> = [];
        userRecordServiceMock.initUserRecord.mockImplementation(() => {
          const reply = new Subject<{ id: string; title: string }>();
          replies.push(reply);
          return reply;
        });
        const states: import('./sneat-user.service').ISneatUserState[] = [];
        service.userState.subscribe((state) => states.push(state));
        authStateSubject.next({
          status: 'authenticated',
          user: { uid: 'buyer', isAnonymous: false } as never,
        });
        await vi.advanceTimersByTimeAsync(100);
        watchers[0].next(missing);
        expect(replies).toHaveLength(1);
        watchers[0].error(new Error('listen failed'));
        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing);
        return { watchers, replies, states };
      }

      it('sends its own init instead of waiting on the old one', async () => {
        vi.useFakeTimers();
        try {
          const { replies, states } = await failListenerWithInitInFlight();
          expect(replies).toHaveLength(2);
          expect(replies[0].observed).toBe(false); // the old request was cancelled
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
        } finally {
          vi.useRealTimers();
        }
      });

      it("ignores the old init's late error", async () => {
        vi.useFakeTimers();
        try {
          const { replies, states } = await failListenerWithInitInFlight();
          replies[0].error(new Error('late'));
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
        } finally {
          vi.useRealTimers();
        }
      });

      it("bounds the wait by the new init's reply, not the old one's", async () => {
        vi.useFakeTimers();
        try {
          const { runTransaction } = await import('firebase/firestore');
          const { replies, states } = await failListenerWithInitInFlight();
          replies[0].next({ id: 'buyer', title: 'Buyer' });
          // Just short of the new init's own dispatch bound.
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          expect(runTransaction).not.toHaveBeenCalled();
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
          replies[1].next({ id: 'buyer', title: 'Buyer' });
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(runTransaction).toHaveBeenCalledOnce();
        } finally {
          vi.useRealTimers();
        }
      });
    });

    describe('an init_user_record that never answers', () => {
      /** Signs in; the listener reports the record missing and the service
       * sends init_user_record, whose reply the test controls. */
      async function signInWithInitInFlight() {
        const { doc, onSnapshot } = await import('firebase/firestore');
        vi.mocked(doc).mockReturnValue({ id: 'buyer', firestore: {} } as never);
        const watchers: Watcher[] = [];
        vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
          watchers.push(observer as Watcher);
          return vi.fn();
        }) as never);
        const replies: Subject<{ id: string; title: string }>[] = [];
        userRecordServiceMock.initUserRecord.mockImplementation(() => {
          const reply = new Subject<{ id: string; title: string }>();
          replies.push(reply);
          return reply;
        });
        const states: import('./sneat-user.service').ISneatUserState[] = [];
        service.userState.subscribe((state) => states.push(state));
        authStateSubject.next({
          status: 'authenticated',
          user: { uid: 'buyer', isAnonymous: false } as never,
        });
        await vi.advanceTimersByTimeAsync(100);
        watchers[0].next(missing);
        expect(replies).toHaveLength(1);
        return { watchers, replies, states };
      }

      const timedOut = () =>
        errorLogger().logError.mock.calls.filter(
          ([error]) =>
            (error as Error)?.message === 'init_user_record did not answer in time',
        );

      it('fails after the readiness timeout, cancels the request and logs it', async () => {
        vi.useFakeTimers();
        try {
          const { replies, states } = await signInWithInitInFlight();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
          expect(replies[0].observed).toBe(true);

          await vi.advanceTimersByTimeAsync(1);
          expect(states.at(-1)?.userRecordStatus).toBe('failed');
          expect(replies[0].observed).toBe(false);
          expect(timedOut()).toEqual([
            [expect.any(Error), 'Failed to initialize user record'],
          ]);
          expect(vi.getTimerCount()).toBe(0);
        } finally {
          vi.useRealTimers();
        }
      });

      it('lets Retry send a new init, bounded again', async () => {
        vi.useFakeTimers();
        try {
          const { watchers, replies, states } = await signInWithInitInFlight();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(states.at(-1)?.userRecordStatus).toBe('failed');

          service.retryUserRecordInitialization();
          await vi.advanceTimersByTimeAsync(100);
          watchers[1].next(missing);
          expect(replies).toHaveLength(2);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');

          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(states.at(-1)?.userRecordStatus).toBe('failed');
          expect(timedOut()).toHaveLength(2);
        } finally {
          vi.useRealTimers();
        }
      });

      it('an acknowledgement just before the deadline hands over to the readiness wait', async () => {
        vi.useFakeTimers();
        try {
          const { runTransaction } = await import('firebase/firestore');
          const { replies, states } = await signInWithInitInFlight();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          replies[0].next({ id: 'buyer', title: 'Buyer' });
          // One timer: the readiness wait replaced the dispatch bound.
          expect(vi.getTimerCount()).toBe(1);

          await vi.advanceTimersByTimeAsync(1);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
          expect(timedOut()).toEqual([]);

          // The readiness wait counts from the acknowledgement.
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 2);
          expect(runTransaction).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(1);
          expect(runTransaction).toHaveBeenCalledOnce();
        } finally {
          vi.useRealTimers();
        }
      });

      it('an error before the deadline fails once and leaves no timer', async () => {
        vi.useFakeTimers();
        try {
          const { replies, states } = await signInWithInitInFlight();
          replies[0].error(new Error('server error'));
          expect(states.at(-1)?.userRecordStatus).toBe('failed');
          expect(vi.getTimerCount()).toBe(0);
        } finally {
          vi.useRealTimers();
        }
      });

      it('sign-out cancels the bound', async () => {
        vi.useFakeTimers();
        try {
          const { replies } = await signInWithInitInFlight();
          authStateSubject.next({ status: 'notAuthenticated' });
          expect(replies[0].observed).toBe(false);
          expect(vi.getTimerCount()).toBe(0);
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(timedOut()).toEqual([]);
        } finally {
          vi.useRealTimers();
        }
      });

      it("another account's sign-in cancels the bound, and its own init is bounded afresh", async () => {
        vi.useFakeTimers();
        try {
          const { watchers, replies, states } = await signInWithInitInFlight();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          const { doc } = await import('firebase/firestore');
          vi.mocked(doc).mockReturnValue({ id: 'seller', firestore: {} } as never);
          authStateSubject.next({
            status: 'authenticated',
            user: { uid: 'seller', isAnonymous: false } as never,
          });
          await vi.advanceTimersByTimeAsync(100);
          watchers[1].next({ ...missing, ref: { id: 'seller' } });
          expect(replies).toHaveLength(2);
          expect(replies[0].observed).toBe(false);
          // The first account's deadline has passed: nothing of it fires.
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
          expect(timedOut()).toEqual([]);
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
          await vi.advanceTimersByTimeAsync(1);
          expect(states.at(-1)?.userRecordStatus).toBe('failed');
          expect(states.at(-1)?.user?.uid).toBe('seller');
        } finally {
          vi.useRealTimers();
        }
      });

      it('the listener retiring (its error) cancels the bound', async () => {
        vi.useFakeTimers();
        try {
          const { watchers, replies } = await signInWithInitInFlight();
          watchers[0].error(new Error('listen failed'));
          expect(replies[0].observed).toBe(false);
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(timedOut()).toEqual([]);
        } finally {
          vi.useRealTimers();
        }
      });

      it('is bounded again when the record goes missing after a ready snapshot', async () => {
        vi.useFakeTimers();
        try {
          const { watchers, replies, states } = await signInWithInitInFlight();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          // Another tab created the record, then it was deleted.
          watchers[0].next(persisted('Other tab'));
          expect(states.at(-1)?.userRecordStatus).toBe('ready');
          watchers[0].next(missing);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
          expect(replies).toHaveLength(1); // the same init is still in flight

          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
          await vi.advanceTimersByTimeAsync(1);
          expect(states.at(-1)?.userRecordStatus).toBe('failed');
          expect(replies[0].observed).toBe(false);
          expect(timedOut()).toHaveLength(1);
        } finally {
          vi.useRealTimers();
        }
      });

      it('after a timeout, ready then missing starts a new init rather than waiting on the cancelled one', async () => {
        vi.useFakeTimers();
        try {
          const { watchers, replies, states } = await signInWithInitInFlight();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(states.at(-1)?.userRecordStatus).toBe('failed');

          watchers[0].next(persisted('Other tab'));
          watchers[0].next(missing);
          expect(replies).toHaveLength(2);
          expect(replies[1].observed).toBe(true);
          expect(states.at(-1)?.userRecordStatus).toBe('loading');
        } finally {
          vi.useRealTimers();
        }
      });

      it('a repeated missing snapshot does not move the deadline', async () => {
        vi.useFakeTimers();
        try {
          const { watchers, states } = await signInWithInitInFlight();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
          watchers[0].next(missing);
          await vi.advanceTimersByTimeAsync(1);
          expect(states.at(-1)?.userRecordStatus).toBe('failed');
        } finally {
          vi.useRealTimers();
        }
      });

      it('dies with its injector', async () => {
        vi.useFakeTimers();
        try {
          await signInWithInitInFlight();
          const logError = errorLogger().logError;
          TestBed.resetTestingModule();
          await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
          expect(logError).not.toHaveBeenCalled();
        } finally {
          vi.useRealTimers();
        }
      });
    });

    it('drops the stale-snapshot guard with its listener, so Retry is not stuck', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        vi.mocked(runTransaction).mockImplementation((async (_db, update) =>
          update({ get: async () => persisted('Read directly') } as never)) as never);
        const { watchers, states } = await signInAndAcknowledgeInit();
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(states.at(-1)?.userRecordStatus).toBe('ready');
        watchers[0].error(new Error('listen failed'));
        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing);
        expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledTimes(2);
        expect(states.at(-1)?.userRecordStatus).toBe('loading');
      } finally {
        vi.useRealTimers();
      }
    });

    it('stops the bound and the listener when its injector is destroyed', async () => {
      vi.useFakeTimers();
      try {
        const { onSnapshot, runTransaction } = await import('firebase/firestore');
        await signInAndAcknowledgeInit();
        const unsubscribe = vi.mocked(onSnapshot).mock.results[0]
          .value as ReturnType<typeof vi.fn>;
        expect(unsubscribe).not.toHaveBeenCalled();
        TestBed.resetTestingModule();
        expect(unsubscribe).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        expect(runTransaction).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not read directly after the user signs out', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        await signInAndAcknowledgeInit();
        authStateSubject.next({ status: 'notAuthenticated' } as never);
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        expect(runTransaction).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('ignores a direct read that rejects after the user signed out', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        let rejectRead: (error: unknown) => void = () => undefined;
        // The last attempt is the one whose failure would be reported.
        for (let i = 1; i < userRecordDirectReadAttempts; i++) {
          vi.mocked(runTransaction).mockRejectedValueOnce(new Error('offline'));
        }
        vi.mocked(runTransaction).mockImplementationOnce(
          (() => new Promise((_resolve, reject) => (rejectRead = reject))) as never,
        );
        await signInAndAcknowledgeInit();
        await vi.advanceTimersByTimeAsync(
          userRecordReadinessTimeoutMs * userRecordDirectReadAttempts,
        );
        expect(runTransaction).toHaveBeenCalledTimes(userRecordDirectReadAttempts);
        authStateSubject.next({ status: 'notAuthenticated' } as never);
        rejectRead(new Error('offline'));
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        // Neither re-armed nor reported.
        expect(runTransaction).toHaveBeenCalledTimes(userRecordDirectReadAttempts);
        expect(errorLogger().logError).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not apply account A's direct read to account B", async () => {
      vi.useFakeTimers();
      try {
        const { doc, runTransaction } = await import('firebase/firestore');
        let resolveRead: (snapshot: unknown) => void = () => undefined;
        vi.mocked(runTransaction).mockImplementation(
          (() => new Promise((resolve) => (resolveRead = resolve))) as never,
        );
        const { states } = await signInAndAcknowledgeInit();
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(runTransaction).toHaveBeenCalledOnce();
        vi.mocked(doc).mockReturnValue({ id: 'other' } as never);
        authStateSubject.next({
          status: 'authenticated',
          user: { uid: 'other', isAnonymous: false } as never,
        });
        resolveRead(persisted('Buyer record'));
        await vi.advanceTimersByTimeAsync(0);
        expect(states.at(-1)).toMatchObject({
          user: { uid: 'other' },
          userRecordStatus: 'loading',
        });
        expect(states.at(-1)?.record).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it('ignores a direct read that resolves after the user signed out', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        let resolveRead: (snapshot: unknown) => void = () => undefined;
        vi.mocked(runTransaction).mockImplementation(
          (() => new Promise((resolve) => (resolveRead = resolve))) as never,
        );
        const { states } = await signInAndAcknowledgeInit();
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(runTransaction).toHaveBeenCalledOnce();
        authStateSubject.next({ status: 'notAuthenticated' } as never);
        const signedOut = states.at(-1);
        resolveRead(persisted('Too late'));
        await vi.advanceTimersByTimeAsync(0);
        expect(states.at(-1)).toBe(signedOut);
        expect(states.at(-1)?.userRecordStatus).not.toBe('ready');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('initializes the record of an account with several linked providers without sending "firebase" as its provider (init_user_record 400)', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'founder' } as never);
      let watcher: { next: (snapshot: unknown) => void } | undefined;
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watcher = observer as typeof watcher;
        return vi.fn();
      }) as never);
      userRecordServiceMock.initUserRecord.mockReturnValue(NEVER);

      authStateSubject.next({
        status: 'authenticated',
        user: {
          uid: 'founder',
          email: 'founder@example.test',
          emailVerified: true,
          isAnonymous: false,
          // Firebase reports "firebase" here once an account has more than one linked provider.
          providerId: 'firebase',
          providerData: [
            { providerId: 'google.com', email: 'founder@example.test' },
            { providerId: 'github.com', email: 'founder@example.test' },
          ],
        } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      watcher?.next({
        ref: { id: 'founder' },
        exists: () => false,
        data: () => undefined,
      });

      expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledWith({
        email: 'founder@example.test',
        emailIsVerified: true,
        authProvider: 'google.com',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks initialization failure and retries before accepting persisted state', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      const watchers: Array<{ next: (snapshot: unknown) => void }> = [];
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watchers.push(observer as (typeof watchers)[number]);
        return vi.fn();
      }) as never);
      userRecordServiceMock.initUserRecord
        .mockReturnValueOnce(throwError(() => new Error('init failed')))
        .mockReturnValueOnce(of({ id: 'buyer', title: 'Buyer' }));
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));
      authStateSubject.next({
        status: 'authenticated',
        user: { uid: 'buyer', isAnonymous: false } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      watchers[0].next({
        ref: { id: 'buyer' },
        exists: () => false,
        data: () => undefined,
      });
      expect(current?.userRecordStatus).toBe('failed');

      service.retryUserRecordInitialization();
      await vi.advanceTimersByTimeAsync(100);
      expect(watchers).toHaveLength(2);
      watchers[1].next({
        ref: { id: 'buyer' },
        exists: () => false,
        data: () => undefined,
      });
      expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledTimes(2);
      expect(current?.userRecordStatus).toBe('loading');
      watchers[1].next({
        ref: { id: 'buyer' },
        exists: () => true,
        data: () => ({ title: 'Buyer' }),
      });
      expect(current?.userRecordStatus).toBe('ready');
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails and retries after a Firestore read error', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      const watchers: Array<{
        next: (snapshot: unknown) => void;
        error: (error: unknown) => void;
      }> = [];
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watchers.push(observer as (typeof watchers)[number]);
        return vi.fn();
      }) as never);
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));
      authStateSubject.next({
        status: 'authenticated',
        user: { uid: 'buyer', isAnonymous: false } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      watchers[0].error(new Error('read failed'));
      expect(current?.userRecordStatus).toBe('failed');

      service.retryUserRecordInitialization();
      await vi.advanceTimersByTimeAsync(100);
      expect(watchers).toHaveLength(2);
      watchers[1].next({
        ref: { id: 'buyer' },
        exists: () => true,
        data: () => ({ title: 'Persisted buyer' }),
      });
      expect(current?.userRecordStatus).toBe('ready');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores snapshots from a prior account after an identity switch', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockImplementation(((_collection, uid) => ({ id: uid })) as never);
      const watchers: Array<{ next: (snapshot: unknown) => void }> = [];
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watchers.push(observer as (typeof watchers)[number]);
        return vi.fn();
      }) as never);
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));
      authStateSubject.next({
        status: 'authenticated',
        user: { uid: 'buyer-a', isAnonymous: false } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      authStateSubject.next({
        status: 'authenticated',
        user: { uid: 'buyer-b', isAnonymous: false } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      watchers[0].next({
        ref: { id: 'buyer-a' },
        exists: () => true,
        data: () => ({ title: 'Old account' }),
      });
      expect(current).toMatchObject({
        user: { uid: 'buyer-b' },
        userRecordStatus: 'loading',
      });

      watchers[1].next({
        ref: { id: 'buyer-b' },
        exists: () => true,
        data: () => ({ title: 'New account' }),
      });
      expect(current).toMatchObject({
        user: { uid: 'buyer-b' },
        record: { title: 'New account' },
        userRecordStatus: 'ready',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the current same-UID anonymous status across the existing watcher', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      let watcher: { next: (snapshot: unknown) => void } | undefined;
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watcher = observer as typeof watcher;
        return vi.fn();
      }) as never);
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));

      const authState = (isAnonymous: boolean): ISneatAuthState => ({
        status: 'authenticated',
        user: { uid: 'buyer', isAnonymous } as never,
      });
      const persistedSnapshot = () => ({
        ref: { id: 'buyer' },
        exists: () => true,
        data: () => ({ title: 'Buyer' }),
      });

      authStateSubject.next(authState(true));
      await vi.advanceTimersByTimeAsync(100);
      watcher?.next(persistedSnapshot());
      expect(current).toMatchObject({
        user: { uid: 'buyer', isAnonymous: true },
        userRecordStatus: 'ready',
      });

      authStateSubject.next(authState(false));
      expect(current?.user?.isAnonymous).toBe(false);
      watcher?.next(persistedSnapshot());
      expect(current).toMatchObject({
        user: { uid: 'buyer', isAnonymous: false },
        userRecordStatus: 'ready',
      });

      authStateSubject.next(authState(true));
      expect(current?.user?.isAnonymous).toBe(true);
      watcher?.next(persistedSnapshot());
      expect(current).toMatchObject({
        user: { uid: 'buyer', isAnonymous: true },
        userRecordStatus: 'ready',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('retains the current UID watcher result during a same-UID token refresh', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      let watcher: { next: (snapshot: unknown) => void } | undefined;
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watcher = observer as typeof watcher;
        return vi.fn();
      }) as never);
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));
      const authenticated: ISneatAuthState = {
        status: 'authenticated',
        loadingPhase: 'ready',
        token: 'buyer-token',
        user: { uid: 'buyer', isAnonymous: false } as never,
      };

      authStateSubject.next(authenticated);
      await vi.advanceTimersByTimeAsync(100);
      watcher?.next({
        ref: { id: 'buyer' },
        exists: () => false,
        data: () => undefined,
      });
      expect(current?.userRecordStatus).toBe('loading');

      authStateSubject.next({
        ...authenticated,
        status: 'authenticating',
        loadingPhase: 'getting-token',
      });
      watcher?.next({
        ref: { id: 'buyer' },
        exists: () => true,
        data: () => ({ title: 'Persisted buyer' }),
      });
      expect(current).toMatchObject({
        user: { uid: 'buyer' },
        record: { title: 'Persisted buyer' },
        userRecordStatus: 'ready',
      });

      authStateSubject.next({
        ...authenticated,
        token: 'refreshed-buyer-token',
      });
      expect(current?.userRecordStatus).toBe('ready');
      expect(current?.record).toMatchObject({ title: 'Persisted buyer' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('retains terminal Firestore errors during a same-UID token refresh for retry', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      let watcher: {
        error: (error: unknown) => void;
      } | undefined;
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watcher = observer as typeof watcher;
        return vi.fn();
      }) as never);
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));
      const authenticated: ISneatAuthState = {
        status: 'authenticated',
        loadingPhase: 'ready',
        token: 'buyer-token',
        user: { uid: 'buyer', isAnonymous: false } as never,
      };

      authStateSubject.next(authenticated);
      await vi.advanceTimersByTimeAsync(100);
      authStateSubject.next({
        ...authenticated,
        status: 'authenticating',
        loadingPhase: 'getting-token',
      });
      watcher?.error(new Error('terminal Firestore read error'));
      expect(current?.userRecordStatus).toBe('failed');

      authStateSubject.next({
        ...authenticated,
        token: 'refreshed-buyer-token',
      });
      expect(current?.userRecordStatus).toBe('failed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('defers missing-record initialization until a same-UID token refresh settles', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      let watcher: { next: (snapshot: unknown) => void } | undefined;
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watcher = observer as typeof watcher;
        return vi.fn();
      }) as never);
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));
      const authenticated: ISneatAuthState = {
        status: 'authenticated',
        loadingPhase: 'ready',
        token: 'buyer-token',
        user: {
          uid: 'buyer',
          email: 'buyer@example.test',
          isAnonymous: false,
        } as never,
      };

      authStateSubject.next(authenticated);
      await vi.advanceTimersByTimeAsync(100);
      authStateSubject.next({
        ...authenticated,
        status: 'authenticating',
        loadingPhase: 'getting-token',
      });
      watcher?.next({
        ref: { id: 'buyer' },
        exists: () => false,
        data: () => undefined,
      });
      expect(userRecordServiceMock.initUserRecord).not.toHaveBeenCalled();
      expect(current?.userRecordStatus).toBe('loading');

      authStateSubject.next({
        ...authenticated,
        token: 'refreshed-buyer-token',
      });
      expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledOnce();
      expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'buyer@example.test' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['persisted', 'missing'])(
    'waits for a new UID token before watching a %s record',
    async (recordState) => {
      vi.useFakeTimers();
      try {
        const { doc, onSnapshot } = await import('firebase/firestore');
        vi.mocked(doc).mockImplementation(((_collection, uid) => ({ id: uid })) as never);
        const watchers: Array<{
          next: (snapshot: unknown) => void;
        }> = [];
        vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
          watchers.push(observer as (typeof watchers)[number]);
          return vi.fn();
        }) as never);
        let current: import('./sneat-user.service').ISneatUserState | undefined;
        service.userState.subscribe((state) => (current = state));
        const accountState = (
          uid: string,
          status: ISneatAuthState['status'],
          token?: string,
        ): ISneatAuthState => ({
          status,
          loadingPhase: status === 'authenticated' && token ? 'ready' : 'getting-token',
          token,
          user: { uid, email: `${uid}@example.test`, isAnonymous: false } as never,
        });

        authStateSubject.next(accountState('buyer-a', 'authenticated', 'token-a'));
        await vi.advanceTimersByTimeAsync(100);
        expect(watchers).toHaveLength(1);

        authStateSubject.next(accountState('buyer-b', 'authenticating'));
        expect(service.currentUserID).toBeUndefined();
        expect(current).toMatchObject({
          user: { uid: 'buyer-b' },
          record: undefined,
          userRecordStatus: 'loading',
        });
        watchers[0].next({
          ref: { id: 'buyer-a' },
          exists: () => false,
          data: () => undefined,
        });
        await vi.advanceTimersByTimeAsync(100);
        expect(watchers).toHaveLength(1);
        expect(userRecordServiceMock.initUserRecord).not.toHaveBeenCalled();

        authStateSubject.next(accountState('buyer-b', 'authenticated', 'token-b'));
        await vi.advanceTimersByTimeAsync(100);
        expect(watchers).toHaveLength(2);
        expect(service.currentUserID).toBe('buyer-b');
        if (recordState === 'persisted') {
          watchers[1].next({
            ref: { id: 'buyer-b' },
            exists: () => true,
            data: () => ({ title: 'Persisted buyer B' }),
          });
          expect(current).toMatchObject({
            user: { uid: 'buyer-b' },
            record: { title: 'Persisted buyer B' },
            userRecordStatus: 'ready',
          });
          expect(userRecordServiceMock.initUserRecord).not.toHaveBeenCalled();
        } else {
          watchers[1].next({
            ref: { id: 'buyer-b' },
            exists: () => false,
            data: () => undefined,
          });
          expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledOnce();
          expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledWith(
            expect.objectContaining({ email: 'buyer-b@example.test' }),
          );
        }
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('ignores a delayed init error from account A after A to B to A', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockImplementation(((_collection, uid) => ({ id: uid })) as never);
      const watchers: Array<{ next: (snapshot: unknown) => void }> = [];
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watchers.push(observer as (typeof watchers)[number]);
        return vi.fn();
      }) as never);
      const oldAInit = new Subject<{ id: string; title: string }>();
      const newAInit = new Subject<{ id: string; title: string }>();
      userRecordServiceMock.initUserRecord
        .mockReturnValueOnce(oldAInit.asObservable())
        .mockReturnValueOnce(newAInit.asObservable());
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));

      const account = (uid: string): ISneatAuthState => ({
        status: 'authenticated',
        user: { uid, isAnonymous: false } as never,
      });
      const missing = (uid: string) => ({
        ref: { id: uid },
        exists: () => false,
        data: () => undefined,
      });
      authStateSubject.next(account('buyer-a'));
      await vi.advanceTimersByTimeAsync(100);
      watchers[0].next(missing('buyer-a'));

      authStateSubject.next(account('buyer-b'));
      await vi.advanceTimersByTimeAsync(100);
      watchers[1].next({
        ref: { id: 'buyer-b' },
        exists: () => true,
        data: () => ({ title: 'Buyer B' }),
      });
      authStateSubject.next(account('buyer-a'));
      await vi.advanceTimersByTimeAsync(100);
      watchers[2].next(missing('buyer-a'));
      expect(userRecordServiceMock.initUserRecord).toHaveBeenCalledTimes(2);

      oldAInit.error(new Error('stale init failure'));
      expect(current).toMatchObject({
        user: { uid: 'buyer-a' },
        userRecordStatus: 'loading',
      });
      newAInit.next({ id: 'buyer-a', title: 'Buyer A' });
      expect(current?.userRecordStatus).toBe('loading');
      watchers[2].next({
        ref: { id: 'buyer-a' },
        exists: () => true,
        data: () => ({ title: 'Persisted buyer A' }),
      });
      expect(current).toMatchObject({
        user: { uid: 'buyer-a' },
        record: { title: 'Persisted buyer A' },
        userRecordStatus: 'ready',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not let a late init error replace a persisted ready snapshot', async () => {
    vi.useFakeTimers();
    try {
      const { doc, onSnapshot } = await import('firebase/firestore');
      vi.mocked(doc).mockReturnValue({ id: 'buyer' } as never);
      let watcher: { next: (snapshot: unknown) => void } | undefined;
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watcher = observer as typeof watcher;
        return vi.fn();
      }) as never);
      const init = new Subject<{ id: string; title: string }>();
      userRecordServiceMock.initUserRecord.mockReturnValue(init.asObservable());
      let current: import('./sneat-user.service').ISneatUserState | undefined;
      service.userState.subscribe((state) => (current = state));
      authStateSubject.next({
        status: 'authenticated',
        user: { uid: 'buyer', isAnonymous: false } as never,
      });
      await vi.advanceTimersByTimeAsync(100);
      watcher?.next({
        ref: { id: 'buyer' },
        exists: () => false,
        data: () => undefined,
      });
      watcher?.next({
        ref: { id: 'buyer' },
        exists: () => true,
        data: () => ({ title: 'Persisted buyer' }),
      });
      expect(current?.userRecordStatus).toBe('ready');

      init.error(new Error('late init failure'));
      expect(current).toMatchObject({
        record: { title: 'Persisted buyer' },
        userRecordStatus: 'ready',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  describe("the email sign-up form's API token", () => {
    const signIn = (uid: string) =>
      authStateSubject.next({
        status: 'authenticated',
        user: { uid, isAnonymous: false } as never,
      });

    it('is dropped unless it is the signed-in account\'s when an account signs in', () => {
      signIn('buyer');
      expect(sneatApiServiceMock.clearApiAuthTokenUnlessFor).toHaveBeenCalledExactlyOnceWith(
        'buyer',
      );
    });

    it('is dropped on sign-out', () => {
      signIn('buyer');
      sneatApiServiceMock.clearApiAuthTokenUnlessFor.mockClear();
      authStateSubject.next({ status: 'notAuthenticated' });
      expect(sneatApiServiceMock.clearApiAuthTokenUnlessFor).toHaveBeenCalledExactlyOnceWith(
        undefined,
      );
    });

    it("is dropped unless it is the next account's when another account is still getting its token", () => {
      signIn('buyer');
      sneatApiServiceMock.clearApiAuthTokenUnlessFor.mockClear();
      authStateSubject.next({
        status: 'authenticating',
        user: { uid: 'seller', isAnonymous: false } as never,
      } as never);
      expect(sneatApiServiceMock.clearApiAuthTokenUnlessFor).toHaveBeenCalledExactlyOnceWith(
        'seller',
      );
    });

    it("is kept through the same account's token refresh", () => {
      signIn('buyer');
      sneatApiServiceMock.clearApiAuthTokenUnlessFor.mockClear();
      authStateSubject.next({
        status: 'authenticated',
        loadingPhase: 'getting-token',
        user: { uid: 'buyer', isAnonymous: false } as never,
      } as never);
      signIn('buyer');
      expect(sneatApiServiceMock.clearApiAuthTokenUnlessFor).not.toHaveBeenCalled();
    });
  });

  describe('email sign-up request (single-flight init_user_record)', () => {
    type Watcher = {
      next: (snapshot: unknown) => void;
      error: (error: unknown) => void;
    };
    const missing = (uid: string) => ({
      ref: { id: uid },
      exists: () => false,
      data: () => undefined,
    });
    const persisted = (uid: string) => ({
      ref: { id: uid },
      exists: () => true,
      data: () => ({ title: 'Pat Person' }),
    });
    const signUpRequest = {
      authProvider: 'password',
      email: 'pat@example.test',
      ianaTimezone: 'Europe/London',
      names: { firstName: 'Pat', lastName: 'Person' },
      space: { type: 'company' as const, title: 'Pat Ltd' },
    };
    const minimalRequestFor = (email: string) => ({
      email,
      emailIsVerified: false,
      authProvider: 'password',
    });
    const user = (uid: string, email: string) =>
      ({
        uid,
        email,
        emailVerified: false,
        isAnonymous: false,
        providerId: 'password',
        providerData: [],
      }) as never;

    let watchers: Watcher[];
    let states: import('./sneat-user.service').ISneatUserState[];
    const errorLogger = () =>
      TestBed.inject(ErrorLogger) as unknown as {
        logError: ReturnType<typeof vi.fn>;
      };

    beforeEach(async () => {
      const { doc, onSnapshot, runTransaction } = await import(
        'firebase/firestore'
      );
      vi.mocked(doc).mockImplementation(((_collection: unknown, id: string) =>
        ({ id })) as never);
      watchers = [];
      vi.mocked(onSnapshot).mockImplementation(((_reference, observer) => {
        watchers.push(observer as Watcher);
        return vi.fn();
      }) as never);
      vi.mocked(runTransaction).mockReset();
      vi.mocked(runTransaction).mockImplementation(
        (() => new Promise(() => undefined)) as never,
      );
      states = [];
      service.userState.subscribe((state) => states.push(state));
    });

    async function signIn(uid: string, email: string): Promise<Watcher> {
      authStateSubject.next({ status: 'authenticated', user: user(uid, email) });
      await vi.advanceTimersByTimeAsync(100);
      return watchers[watchers.length - 1];
    }

    const initRequests = () =>
      userRecordServiceMock.initUserRecord.mock.calls.map(([request]) => request);

    it('holds the init of the new account until its sign-up reports the account, then sends the full request once', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.next(missing('new-uid'));
        expect(initRequests()).toEqual([]);
        expect(states.at(-1)?.userRecordStatus).toBe('loading');

        signUp.accountCreated('new-uid');

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('sends the full request once when the account is reported before the listener sees the record missing', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');

        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('holds an account whose email matches whatever its case', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp({
          ...signUpRequest,
          email: 'Pat@Example.Test ',
        });

        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        expect(initRequests()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not hold or take over an account with another email', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest);

        (await signIn('other-uid', 'other@example.test')).next(
          missing('other-uid'),
        );

        expect(initRequests()).toEqual([minimalRequestFor('other@example.test')]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('gives its request only to the account it reported, not to another with its email', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');

        (await signIn('recreated-uid', 'pat@example.test')).next(
          missing('recreated-uid'),
        );

        expect(initRequests()).toEqual([minimalRequestFor('pat@example.test')]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('sends the minimal request once the sign-up withdraws', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        signUp.withdraw();

        expect(initRequests()).toEqual([minimalRequestFor('pat@example.test')]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the request when a withdrawal comes after the account was reported', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        signUp.accountCreated('new-uid');
        signUp.withdraw();

        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("a second, failed sign-up with the same email does not drop the first one's request", async () => {
      vi.useFakeTimers();
      try {
        const first = service.expectEmailSignUp(signUpRequest);
        const second = service.expectEmailSignUp({
          ...signUpRequest,
          names: { firstName: 'Second', lastName: 'Try' },
        });
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        second.withdraw();
        expect(initRequests()).toEqual([]);
        first.accountCreated('new-uid');

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the request while the previous (anonymous) identity is still signed in', async () => {
      vi.useFakeTimers();
      try {
        authStateSubject.next({
          status: 'authenticated',
          user: { uid: 'anon', isAnonymous: true, providerData: [] } as never,
        });
        await vi.advanceTimersByTimeAsync(100);
        const signUp = service.expectEmailSignUp(signUpRequest);
        watchers[0].next(persisted('anon'));

        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        signUp.accountCreated('new-uid');

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('drops a held init with its listener: Retry initializes with the full request', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.error(new Error('listen failed'));
        expect(states.at(-1)?.userRecordStatus).toBe('failed');

        signUp.accountCreated('new-uid');
        expect(initRequests()).toEqual([]);

        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing('new-uid'));
        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('sends nothing for a held init of an account that was replaced', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        await signIn('other-uid', 'other@example.test');

        signUp.accountCreated('new-uid');

        expect(initRequests()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('fails after the readiness timeout without sending anything, and keeps the request', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1);
        expect(states.at(-1)?.userRecordStatus).toBe('loading');

        await vi.advanceTimersByTimeAsync(1);
        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        expect(initRequests()).toEqual([]);

        // Retry before the report holds again...
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing('new-uid'));
        expect(initRequests()).toEqual([]);
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(states.at(-1)?.userRecordStatus).toBe('failed');

        // ...and Retry after it sends the full request once.
        signUp.accountCreated('new-uid');
        expect(initRequests()).toEqual([]);
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[2].next(missing('new-uid'));
        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('fails at the deadline even during a same-UID token refresh', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        authStateSubject.next({
          status: 'authenticating',
          loadingPhase: 'getting-token',
          user: user('new-uid', 'pat@example.test'),
        } as never);

        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);

        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        expect(initRequests()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("another missing snapshot does not move the hold's deadline", async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest);
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1000);

        watcher.next(missing('new-uid'));
        await vi.advanceTimersByTimeAsync(1000);

        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        expect(initRequests()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("another attempt's withdrawal does not move the hold's deadline", async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest);
        const other = service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs - 1000);

        other.withdraw();
        await vi.advanceTimersByTimeAsync(1000);

        expect(states.at(-1)?.userRecordStatus).toBe('failed');
        expect(initRequests()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('a sign-up that reports after its account signed out still initializes that account, once', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        authStateSubject.next({ status: 'notAuthenticated' } as never);
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        expect(initRequests()).toEqual([]);

        signUp.accountCreated('new-uid');
        expect(initRequests()).toEqual([]);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('a hold dies with its injector', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        const statesBefore = states.length;
        TestBed.resetTestingModule();

        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);
        signUp.accountCreated('new-uid');

        expect(states).toHaveLength(statesBefore);
        expect(initRequests()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('a held init from before Retry sends nothing: the new listener decides', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.error(new Error('listen failed'));
        service.retryUserRecordInitialization();
        expect(states.at(-1)?.userRecordStatus).toBe('loading');

        signUp.accountCreated('new-uid');
        expect(initRequests()).toEqual([]);
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(persisted('new-uid'));

        // The record exists without this sign-up's data: sent once, now.
        expect(initRequests()).toEqual([signUpRequest]);
        expect(states.at(-1)?.userRecordStatus).toBe('ready');
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps holding through a same-UID token refresh, then sends the full request once', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        authStateSubject.next({
          status: 'authenticating',
          loadingPhase: 'getting-token',
          user: user('new-uid', 'pat@example.test'),
        } as never);

        signUp.accountCreated('new-uid');
        expect(initRequests()).toEqual([]);

        authStateSubject.next({
          status: 'authenticated',
          user: user('new-uid', 'pat@example.test'),
        });
        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('sends a request reported after another tab initialized the record, once', async () => {
      vi.useFakeTimers();
      try {
        const signUp = service.expectEmailSignUp(signUpRequest);
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.next(persisted('new-uid'));
        expect(initRequests()).toEqual([]);

        signUp.accountCreated('new-uid');
        expect(initRequests()).toEqual([signUpRequest]);
        expect(states.at(-1)?.userRecordStatus).toBe('ready');

        // Forgotten once sent: a later missing record gets the minimal request.
        watcher.next(missing('new-uid'));
        expect(initRequests()).toEqual([
          signUpRequest,
          minimalRequestFor('pat@example.test'),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('sends a reported request once when the record already exists at sign-in', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');

        watcher.next(persisted('new-uid'));
        watcher.next(persisted('new-uid'));

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancels a ready-record send still waiting when another account takes over, so it never carries that account's token", async () => {
      vi.useFakeTimers();
      try {
        const reply = new Subject<{ id: string }>();
        userRecordServiceMock.initUserRecord.mockReturnValueOnce(reply);
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        (await signIn('new-uid', 'pat@example.test')).next(persisted('new-uid'));
        expect(initRequests()).toEqual([signUpRequest]);
        expect(reply.observed).toBe(true);

        await signIn('other-uid', 'other@example.test');

        expect(reply.observed).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps a ready-record send's request when the listener's error cancels it, and sends it again on Retry", async () => {
      vi.useFakeTimers();
      try {
        const reply = new Subject<{ id: string }>();
        userRecordServiceMock.initUserRecord
          .mockReturnValueOnce(reply)
          .mockReturnValueOnce(of({ id: 'new-uid' }));
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        (await signIn('new-uid', 'pat@example.test')).next(persisted('new-uid'));
        expect(initRequests()).toEqual([signUpRequest]);

        watchers[0].error(new Error('listen failed'));
        expect(reply.observed).toBe(false);
        expect(states.at(-1)?.userRecordStatus).toBe('failed');

        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(persisted('new-uid'));
        expect(initRequests()).toEqual([signUpRequest, signUpRequest]);
        // Answered: forgotten, so a later snapshot sends nothing.
        watchers[1].next(persisted('new-uid'));
        expect(initRequests()).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps an init's request when ready arrives before its reply and the listener's error cancels it", async () => {
      vi.useFakeTimers();
      try {
        const reply = new Subject<{ id: string }>();
        userRecordServiceMock.initUserRecord
          .mockReturnValueOnce(reply)
          .mockReturnValueOnce(of({ id: 'new-uid' }));
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.next(persisted('new-uid'));
        expect(initRequests()).toEqual([signUpRequest]);

        watcher.error(new Error('listen failed'));
        expect(reply.observed).toBe(false);
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(persisted('new-uid'));

        expect(initRequests()).toEqual([signUpRequest, signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('forgets an init\'s request when its reply comes after the record is ready', async () => {
      vi.useFakeTimers();
      try {
        const reply = new Subject<{ id: string }>();
        userRecordServiceMock.initUserRecord.mockReturnValueOnce(reply);
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.next(persisted('new-uid'));
        reply.next({ id: 'new-uid' });

        // Deleted and recreated: the minimal request, not the sign-up's again.
        watcher.next(missing('new-uid'));
        expect(initRequests()).toEqual([
          signUpRequest,
          minimalRequestFor('pat@example.test'),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('an init takes over from a ready-record send still unanswered when the record goes missing', async () => {
      vi.useFakeTimers();
      try {
        const readySend = new Subject<{ id: string }>();
        const init = new Subject<{ id: string }>();
        userRecordServiceMock.initUserRecord
          .mockReturnValueOnce(readySend)
          .mockReturnValueOnce(init)
          .mockReturnValueOnce(of({ id: 'new-uid' }));
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(persisted('new-uid'));
        watcher.next(missing('new-uid'));

        // One send at a time: the init replaced the ready-record send.
        expect(initRequests()).toEqual([signUpRequest, signUpRequest]);
        expect(readySend.observed).toBe(false);
        expect(init.observed).toBe(true);

        // The init's cancellation keeps the request for Retry.
        watcher.error(new Error('listen failed'));
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(persisted('new-uid'));
        expect(initRequests()).toEqual([
          signUpRequest,
          signUpRequest,
          signUpRequest,
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('an answered ready-record send leaves nothing to take over', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(persisted('new-uid'));
        watcher.next(missing('new-uid'));

        // Answered at once and forgotten: a recreate gets the minimal request.
        expect(initRequests()).toEqual([
          signUpRequest,
          minimalRequestFor('pat@example.test'),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("sends a failed init's request when the record turns out ready", async () => {
      vi.useFakeTimers();
      try {
        userRecordServiceMock.initUserRecord
          .mockReturnValueOnce(throwError(() => new Error('init failed')))
          .mockReturnValueOnce(of({ id: 'new-uid' }));
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        expect(states.at(-1)?.userRecordStatus).toBe('failed');

        watcher.next(persisted('new-uid'));
        expect(initRequests()).toEqual([signUpRequest, signUpRequest]);
        watcher.next(persisted('new-uid'));
        expect(initRequests()).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not resend an acknowledged init's request after the listener's error and Retry", async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        expect(initRequests()).toEqual([signUpRequest]);

        watcher.error(new Error('listen failed'));
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(persisted('new-uid'));

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("forgets a ready-record send's request when it fails, as the form's own POST did", async () => {
      vi.useFakeTimers();
      try {
        userRecordServiceMock.initUserRecord.mockReturnValueOnce(
          throwError(() => new Error('init failed')),
        );
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        (await signIn('new-uid', 'pat@example.test')).next(persisted('new-uid'));
        expect(initRequests()).toEqual([signUpRequest]);
        expect(errorLogger().logError).toHaveBeenCalledWith(
          expect.any(Error),
          'Failed to initialize user record',
        );

        watchers[0].error(new Error('listen failed'));
        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(persisted('new-uid'));

        expect(initRequests()).toEqual([signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("sends a timed-out init's request when the record turns out ready", async () => {
      vi.useFakeTimers();
      try {
        userRecordServiceMock.initUserRecord
          .mockReturnValueOnce(new Subject())
          .mockReturnValueOnce(of({ id: 'new-uid' }));
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(states.at(-1)?.userRecordStatus).toBe('failed');

        watcher.next(persisted('new-uid'));
        expect(initRequests()).toEqual([signUpRequest, signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('a hold ends when the listener delivers the record: no failure at the deadline', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest);
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.next(persisted('new-uid'));

        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs * 2);

        expect(states.at(-1)?.userRecordStatus).toBe('ready');
        expect(errorLogger().logError).not.toHaveBeenCalled();
        expect(initRequests()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('resends the full request on Retry after the bounded wait fails', async () => {
      vi.useFakeTimers();
      try {
        const { runTransaction } = await import('firebase/firestore');
        vi.mocked(runTransaction)
          .mockImplementationOnce((async (_db, update) =>
            update({ get: async () => missing('new-uid') } as never)) as never)
          .mockImplementationOnce((async (_db, update) =>
            update({ get: async () => persisted('new-uid') } as never)) as never);
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(states.at(-1)?.userRecordStatus).toBe('failed');

        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing('new-uid'));

        expect(initRequests()).toEqual([signUpRequest, signUpRequest]);
        // The retried init is bounded like the first one.
        await vi.advanceTimersByTimeAsync(userRecordReadinessTimeoutMs);
        expect(states.at(-1)?.userRecordStatus).toBe('ready');
      } finally {
        vi.useRealTimers();
      }
    });

    it('resends the full request on Retry after init_user_record failed', async () => {
      vi.useFakeTimers();
      try {
        userRecordServiceMock.initUserRecord
          .mockReturnValueOnce(throwError(() => new Error('init failed')))
          .mockReturnValueOnce(of({ id: 'new-uid' }));
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));
        expect(states.at(-1)?.userRecordStatus).toBe('failed');

        service.retryUserRecordInitialization();
        await vi.advanceTimersByTimeAsync(100);
        watchers[1].next(missing('new-uid'));

        expect(initRequests()).toEqual([signUpRequest, signUpRequest]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('forgets the request once the record is ready', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        const watcher = await signIn('new-uid', 'pat@example.test');
        watcher.next(missing('new-uid'));
        watcher.next(persisted('new-uid'));
        expect(states.at(-1)?.userRecordStatus).toBe('ready');

        // The record disappears later: re-initialization no longer carries sign-up data.
        watcher.next(missing('new-uid'));

        expect(initRequests()).toEqual([
          signUpRequest,
          minimalRequestFor('pat@example.test'),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('forgets the request when its account signs out', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        authStateSubject.next({ status: 'notAuthenticated' } as never);
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        expect(initRequests()).toEqual([
          signUpRequest,
          minimalRequestFor('pat@example.test'),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('forgets the request when another account replaces its account', async () => {
      vi.useFakeTimers();
      try {
        service.expectEmailSignUp(signUpRequest).accountCreated('new-uid');
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        (await signIn('other-uid', 'other@example.test')).next(
          missing('other-uid'),
        );
        (await signIn('new-uid', 'pat@example.test')).next(missing('new-uid'));

        expect(initRequests()).toEqual([
          signUpRequest,
          minimalRequestFor('other@example.test'),
          minimalRequestFor('pat@example.test'),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

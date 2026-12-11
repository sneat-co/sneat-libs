import {
  DestroyRef,
  Injectable,
  inject,
  Injector,
  runInInjectionContext,
} from '@angular/core';
import {
  // Action,
  Firestore as AngularFirestore,
  CollectionReference,
  DocumentSnapshot,
  collection,
  doc,
  onSnapshot,
  runTransaction,
  Unsubscribe,
} from 'firebase/firestore';
import { SneatApiService } from '@sneat/api';
import { IUserRecord } from '@sneat/auth-models';
import {
  ErrorLogger,
  IErrorLogger,
  SneatUrlOperationBlocker,
} from '@sneat/core';
import {
  initialSneatAuthState,
  AuthStatuses,
  ISneatAuthState,
  ISneatAuthUser,
  SneatAuthStateService,
} from '../sneat-auth-state-service';
import { BehaviorSubject, Observable, ReplaySubject, Subscription } from 'rxjs';
import { initUserRecordRequestFromAuthUser } from './init-user-record-request';
import { IInitUserRecordRequest, UserRecordService } from './user-record.service';

export interface ISneatUserState extends ISneatAuthState {
  record?: IUserRecord | null; // undefined => not loaded yet, null = does not exists
  /** Ready only after a matching persisted Firestore user record is observed. */
  userRecordStatus?: 'loading' | 'ready' | 'failed';
}

const UsersCollection = 'users';

/**
 * How long to wait, after init_user_record succeeded, for the user-record
 * listener to deliver the persisted record before reading it directly; also
 * how long init_user_record itself may go unanswered before the record is
 * reported failed, so Retry appears.
 *
 * The listener normally delivers within milliseconds of the API reply. The
 * Firestore emulator can deliver a just-created doc after it already reported
 * the doc missing at a later read time; the SDK then drops the create as
 * outdated and the listener never sees the record, so without this bound a new
 * account would wait on "Preparing your account…" until the page reloads.
 */
export const userRecordReadinessTimeoutMs = 5000;

/**
 * Direct reads tried before giving up when they fail (e.g. offline) rather
 * than find no record; each comes userRecordReadinessTimeoutMs after the last,
 * and the listener stays subscribed meanwhile.
 */
export const userRecordDirectReadAttempts = 3;

/** An email sign-up's init_user_record request: the email names the account. */
export interface IEmailSignUpInitRequest extends IInitUserRecordRequest {
  readonly email: string;
}

/** One email sign-up attempt, as SneatUserService.expectEmailSignUp returns it. */
export interface IEmailSignUpAttempt {
  /**
   * The account exists and API requests can authenticate as it (the caller set
   * its token, if it has to): its record is initialized with the request.
   */
  accountCreated(uid: string): void;
  /** Creating the account, or reading its token, failed: forget the request. */
  withdraw(): void;
}

interface IEmailSignUp {
  readonly request: IEmailSignUpInitRequest;
  uid?: string;
  /** This service has sent the request for its account, and not cancelled it. */
  sent?: boolean;
  /** A send of the request is in flight. */
  inFlight?: boolean;
  /**
   * The last send onUserRecordReady made of the request; an init takes over
   * from it (cancels it). Once answered or cancelled it is closed: harmless.
   */
  readySend?: Subscription;
}

const sameEmail = (a?: string | null, b?: string | null): boolean =>
  !!a?.trim() && a.trim().toLowerCase() === b?.trim().toLowerCase();

@Injectable({ providedIn: 'root' }) // TODO: lazy loading
export class SneatUserService {
  private readonly errorLogger = inject<IErrorLogger>(ErrorLogger);
  private readonly sneatApiService = inject(SneatApiService);
  private readonly userRecordService = inject(UserRecordService);
  private readonly operationBlocker = inject(SneatUrlOperationBlocker);

  // private userDocSubscription?: Subscription;
  private readonly injector = inject(Injector);
  private readonly userCollection: CollectionReference<IUserRecord>;
  private readonly userDocRef = (uid: string) =>
    runInInjectionContext(this.injector, () => doc(this.userCollection, uid));

  private uid?: string;
  private pendingUID?: string;
  private currentAuthState?: ISneatAuthState;
  private pendingAuthState?: ISneatAuthState;
  private deferredMissingUserDocSnapshot?: DocumentSnapshot<IUserRecord>;
  private $userTitle?: string;
  private watchTimer?: ReturnType<typeof setTimeout>;
  private watchGeneration = 0;
  private accountGeneration = 0;
  /** The in-flight init_user_record of the current listener, if any. */
  private activeInit?: {
    uid: string;
    accountGeneration: number;
    watchGeneration: number;
    subscription?: Subscription;
    /** The email sign-up whose request this init carries, if any. */
    signUp?: IEmailSignUp;
  };
  private initAcknowledged?: { uid: string; accountGeneration: number };
  private readinessTimer?: ReturnType<typeof setTimeout>;
  /**
   * Set when a direct read confirmed the record the current listener has not
   * delivered; cleared with that listener or when it delivers the record.
   */
  private directlyReadRecord?: { uid: string; accountGeneration: number };
  /**
   * Email sign-ups and their full init_user_record requests (names, Space).
   * Until its account exists, an attempt only defers the init of an account
   * with its email; then it is bound to that uid, and the service's own init,
   * and Retry, send its request in place of the minimal one derived from the
   * auth user, until the record is ready or the account is signed out.
   */
  private readonly emailSignUps = new Set<IEmailSignUp>();
  /**
   * Sign-up requests sent for a record that already existed; scoped to the
   * current listener like activeInit, so an identity change cancels one still
   * waiting for a token rather than let it go out under the next account's.
   */
  private readyRecordSends = new Subscription();
  /**
   * The current listener's init, held for an email sign-up that has not yet
   * reported its account; retired with the listener. Its timer bounds the
   * hold by userRecordReadinessTimeoutMs.
   */
  private deferredInit?: {
    authUser: ISneatAuthUser;
    timer: ReturnType<typeof setTimeout>;
  };
  private readonly firestore: AngularFirestore;

  private readonly userChanged$ = new ReplaySubject<string | undefined>(1);
  public readonly userChanged = this.userChanged$.asObservable();

  private readonly userState$ = new BehaviorSubject<ISneatUserState>(
    initialSneatAuthState,
  );

  public readonly userState = this.userState$.asObservable();

  private _unsubscribeFromUserDoc?: Unsubscribe;

  /**
   * Retires the current listener and everything scoped to it: its readiness
   * timer, the stale-snapshot guard, a deferred missing snapshot and any
   * in-flight init_user_record (Retry and identity changes start their own).
   */
  private unsubscribeFromUserDoc() {
    // The listener's sends are cancelled below, possibly before they reached
    // the server: keep their requests to send again.
    for (const signUp of this.emailSignUps) this.cancelledSend(signUp);
    this.clearReadinessTimer();
    this.directlyReadRecord = undefined;
    this.deferredMissingUserDocSnapshot = undefined;
    this.clearDeferredInit();
    this.readyRecordSends.unsubscribe();
    this.readyRecordSends = new Subscription();
    this.activeInit?.subscription?.unsubscribe();
    this.activeInit = undefined;
    clearTimeout(this.watchTimer);
    this.watchTimer = undefined;
    this.watchGeneration++;
    if (this._unsubscribeFromUserDoc) {
      this._unsubscribeFromUserDoc();
      this._unsubscribeFromUserDoc = undefined;
    }
  }

  constructor() {
    const afs = inject(AngularFirestore);
    this.firestore = afs;
    const sneatAuthStateService = inject(SneatAuthStateService);
    this.userCollection = collection(
      afs,
      UsersCollection,
    ) as CollectionReference<IUserRecord>;
    const authStateSubscription = sneatAuthStateService.authState.subscribe({
      next: this.onAuthStateChanged,
      error: this.errorLogger.logErrorHandler('failed to get sneat auth state'),
    });
    // The service can be provided in a lazy route's injector: stop its timers
    // and listener with it, so none fires into a destroyed injector.
    inject(DestroyRef).onDestroy(() => {
      authStateSubscription.unsubscribe();
      this.emailSignUps.clear();
      this.accountGeneration++;
      this.unsubscribeFromUserDoc();
    });
  }

  public get currentUserID(): string | undefined {
    return this.uid;
  }

  // public get userTitle(): string | undefined {
  // 	return this.$userTitle;
  // }

  public setUserCountry(countryID: string): Observable<void> {
    return this.sneatApiService.post('users/set_user_country', { countryID });
  }

  /**
   * Starts an email sign-up whose account is about to be created, so that
   * account is initialized once, by this service, with the names and Space the
   * user typed, and Retry sends them again.
   *
   * Call it before creating the account: Firebase announces the new user
   * before account creation resolves, and until the attempt reports its
   * account (accountCreated) or failure (withdraw), the service defers the
   * init of an account with this email rather than send a minimal request,
   * or one the API cannot authenticate yet.
   */
  public expectEmailSignUp(
    request: IEmailSignUpInitRequest,
  ): IEmailSignUpAttempt {
    const signUp: IEmailSignUp = { request };
    this.emailSignUps.add(signUp);
    return {
      accountCreated: (uid: string) => {
        if (!uid || signUp.uid || !this.emailSignUps.has(signUp)) return;
        signUp.uid = uid;
        if (
          uid === this.uid &&
          this.userState$.value.userRecordStatus === 'ready'
        ) {
          // Initialized already (e.g. by another tab): still apply this
          // sign-up's names and Space, once.
          this.onUserRecordReady(uid);
        }
        this.resumeDeferredInit();
      },
      withdraw: () => {
        if (signUp.uid || !this.emailSignUps.delete(signUp)) return;
        this.resumeDeferredInit();
      },
    };
  }

  /** Drops sign-ups bound to an account other than `uid`. */
  private retireEmailSignUpsUnlessFor(uid?: string): void {
    for (const signUp of this.emailSignUps) {
      if (signUp.uid && signUp.uid !== uid) this.emailSignUps.delete(signUp);
    }
  }

  /**
   * Forgets the sign-ups of `uid` once its record exists. One whose request
   * was never sent (the record was initialized elsewhere, e.g. in another
   * tab) still sends it, once: init_user_record also updates an existing
   * record with the names and Space.
   */
  private onUserRecordReady(uid: string): void {
    for (const signUp of this.emailSignUps) {
      if (signUp.uid !== uid) continue;
      if (signUp.sent) {
        // Forgotten once no send of it can still be cancelled.
        if (!signUp.inFlight) this.emailSignUps.delete(signUp);
        continue;
      }
      signUp.sent = true;
      signUp.inFlight = true;
      // Answered, it was applied to the existing record (or failed, logged,
      // as the form's own POST was): forget the request either way.
      const answered = () => this.emailSignUps.delete(signUp);
      const send = this.userRecordService.initUserRecord(signUp.request).subscribe({
        next: answered,
        error: (error) => {
          answered();
          this.errorLogger.logError(error, 'Failed to initialize user record');
        },
      });
      signUp.readySend = send;
      this.readyRecordSends.add(send);
    }
  }

  /**
   * An init carrying the sign-up's request was answered: forget it once ready.
   * (Its callbacks run only for the current account: identity changes cancel it.)
   */
  private finishedSend(signUp: IEmailSignUp): void {
    signUp.inFlight = false;
    if (this.userState$.value.userRecordStatus === 'ready')
      this.emailSignUps.delete(signUp);
  }

  /**
   * A send of the sign-up's request was cancelled, or the init carrying it
   * failed: it is unsent again, so a ready record gets it and Retry resends it.
   */
  private cancelledSend(signUp: IEmailSignUp | undefined): void {
    if (!signUp?.inFlight) return;
    signUp.inFlight = false;
    signUp.sent = false;
  }

  /**
   * The request to initialize `authUser` with: its own sign-up's, else the
   * minimal one, or undefined while a sign-up with its email has not yet
   * reported how account creation went.
   */
  private initUserRecordRequestFor(
    authUser: ISneatAuthUser,
  ): { request: IInitUserRecordRequest; signUp?: IEmailSignUp } | undefined {
    let pending = false;
    let ownSignUp: IEmailSignUp | undefined;
    for (const signUp of this.emailSignUps) {
      if (signUp.uid === authUser.uid) ownSignUp = signUp;
      else if (
        !signUp.uid &&
        sameEmail(signUp.request.email, authUser.email)
      )
        pending = true;
    }
    if (ownSignUp) return { request: ownSignUp.request, signUp: ownSignUp };
    return pending
      ? undefined
      : { request: initUserRecordRequestFromAuthUser(authUser) };
  }

  private holdInit(authUser: ISneatAuthUser): void {
    if (this.deferredInit) return; // already held, and already bounded
    const timer = setTimeout(() => {
      // The sign-up has not reported its account (e.g. its token read hangs).
      // Send nothing: before the report the API may not have this account's
      // token. Fail, so the user gets Retry; the request is kept, and a Retry
      // after the report sends it.
      this.deferredInit = undefined;
      this.setUserRecordStatus(
        authUser.uid,
        { status: 'authenticated', user: authUser },
        'failed',
      );
      this.errorLogger.logError(
        new Error('email sign-up did not report its account in time'),
        'User record not initialized',
      );
    }, userRecordReadinessTimeoutMs);
    this.deferredInit = { authUser, timer };
  }

  private clearDeferredInit(): void {
    clearTimeout(this.deferredInit?.timer);
    this.deferredInit = undefined;
  }

  private resumeDeferredInit(): void {
    const deferred = this.deferredInit;
    // During a same-UID token refresh the listener holds init as well; the
    // refreshed auth state resumes it.
    // A hold only exists while its record is loading: the record arriving,
    // the deadline and the listener's end all clear it.
    if (!deferred || this.pendingAuthState) return;
    // Still held (e.g. another attempt withdrew): keep the hold's deadline.
    if (!this.initUserRecordRequestFor(deferred.authUser)) return;
    this.clearDeferredInit();
    this.initUserRecordFromAuthUser(deferred.authUser);
  }

  /**
   * Watches another user's readable profile record without changing the
   * authenticated user's state. Firestore rules remain the authorization
   * boundary (for example, shared-Space membership); callers only depend on
   * this user-domain service rather than the persistence SDK.
   */
  public watchUserRecordByID(userID: string): Observable<IUserRecord | null> {
    return new Observable<IUserRecord | null>((subscriber) => {
      if (!userID || this.operationBlocker.isBlocked('server-requests')) {
        subscriber.next(null);
        subscriber.complete();
        return undefined;
      }
      const userDocRef = this.userDocRef(userID);
      return runInInjectionContext(this.injector, () =>
        onSnapshot(userDocRef, {
          next: (snapshot) =>
            subscriber.next(snapshot.exists() ? snapshot.data() : null),
          error: (error) => subscriber.error(error),
        }),
      );
    });
  }

  public onUserSignedIn(authState: ISneatAuthState): void {
    const authUser = authState.user;
    // afUser.getIdToken().then(idToken => {
    // 	console.log('Firebase idToken:', idToken);
    // }).catch(err => this.errorLoggerService.logError(err, 'Failed to get Firebase ID token'));
    if (authUser?.email && authUser.emailVerified) {
      this.$userTitle = authUser.email;
    }
    this.pendingUID = undefined;
    if (this.uid === authUser?.uid) {
      this.currentAuthState = authState;
      this.pendingAuthState = undefined;
      const current = this.userState$.value;
      if (current.user?.isAnonymous !== authUser?.isAnonymous) {
        this.userState$.next({
          ...authState,
          record: current.record,
          userRecordStatus: current.userRecordStatus,
        });
      }
      const deferredSnapshot = this.deferredMissingUserDocSnapshot;
      this.deferredMissingUserDocSnapshot = undefined;
      if (deferredSnapshot) {
        this.userDocChanged(deferredSnapshot, authState, this.watchGeneration);
      }
      this.resumeDeferredInit();
      return;
    }
    this.pendingAuthState = undefined;
    this.deferredMissingUserDocSnapshot = undefined;
    this.unsubscribeFromUserDoc();
    this.dropApiTokenUnlessFor(authUser?.uid);
    if (!authUser) {
      if (this.userState$.value?.record !== null) {
        this.userState$.next({ ...this.userState$.value });
      }
      return;
    }
    const { uid } = authUser;
    this.retireEmailSignUpsUnlessFor(uid);
    this.currentAuthState = authState;
    this.accountGeneration++;
    this.initAcknowledged = undefined;
    this.uid = uid;
    this.userState$.next({
      ...authState,
      userRecordStatus: 'loading',
    });
    this.userChanged$.next(uid);
    this.watchUserRecord(uid, authState);
  }

  private watchUserRecord(uid: string, authState: ISneatAuthState): void {
    // console.log(
    //   `SneatUserService.watchUserRecord(uid=${uid}): Loading user record...`,
    // );
    this.unsubscribeFromUserDoc();
    const generation = this.watchGeneration;
    if (this.operationBlocker.isBlocked('server-requests')) {
      this.setUserRecordStatus(uid, authState, 'failed');
      return;
    }

    // TODO: Remove - setTimeout() not needed but trying to troubleshoot user record issue
    this.watchTimer = setTimeout(() => {
      this.watchTimer = undefined;
      if (!this.isCurrentIdentity(uid, authState, generation)) return;
      if (this.operationBlocker.isBlocked('server-requests')) {
        this.setUserRecordStatus(uid, authState, 'failed');
        return;
      }
      try {
        const userDocRef = this.userDocRef(uid);
        const unsubscribe = runInInjectionContext(
          this.injector,
          () =>
            onSnapshot(userDocRef, {
              next: (userDocSnapshot) => {
                const currentAuthState = this.currentAuthState;
                if (
                  !currentAuthState ||
                  !this.isCurrentIdentity(uid, currentAuthState, generation)
                )
                  return;
                // console.log(
                //   `SneatUserService.watchUserRecord(uid=${uid}) => userDocSnapshot:`,
                //   userDocSnapshot,
                // );
                this.userDocChanged(
                  userDocSnapshot,
                  currentAuthState,
                  generation,
                );
              },
              error: (err) => {
                const currentAuthState = this.currentAuthState;
                if (
                  !currentAuthState ||
                  !this.isCurrentIdentity(uid, currentAuthState, generation)
                )
                  return;
                // Retire the listener first, so a subscriber that retries as soon
                // as it sees 'failed' starts a watch nothing here tears down.
                this.unsubscribeFromUserDoc();
                this.setUserRecordStatus(uid, currentAuthState, 'failed');
                this.errorLogger.logError(err, 'Failed to read user record');
              },
            }),
        );
        if (this.watchGeneration === generation) {
          this._unsubscribeFromUserDoc = unsubscribe;
        } else {
          unsubscribe();
        }
      } catch (err) {
        const currentAuthState = this.currentAuthState;
        if (
          currentAuthState &&
          this.isCurrentIdentity(uid, currentAuthState, generation)
        ) {
          this.deferredMissingUserDocSnapshot = undefined;
          this.setUserRecordStatus(uid, currentAuthState, 'failed');
          this.errorLogger.logError(err, 'Failed to watch user record');
        }
        return;
      }
    }, 100);
  }

  private onAuthStateChanged = (authState: ISneatAuthState): void => {
    // console.log('SneatUserService => authState changed:', authState);
    if (authState.user) {
      if (this.isReadyForUserRecord(authState)) {
        this.onUserSignedIn(authState);
      } else {
        this.onAuthStatePending(authState);
      }
    } else {
      this.userState$.next(authState);
      this.userChanged$.next(undefined);
      this.onUserSignedOut();
    }
  };

  private isReadyForUserRecord(authState: ISneatAuthState): boolean {
    if (authState.status !== AuthStatuses.authenticated) return false;
    // Older callers that provide the original minimal auth-state shape remain
    // supported. SneatAuthStateService always includes loadingPhase and token.
    return authState.loadingPhase === undefined ||
      (authState.loadingPhase === 'ready' && !!authState.token);
  }

  private onAuthStatePending(authState: ISneatAuthState): void {
    const uid = authState.user?.uid;
    if (!uid) return;

    // A token refresh for the account already owning this watcher must not
    // replace its stable authenticated identity with a transient auth state.
    if (this.uid === uid && this.currentAuthState?.status === AuthStatuses.authenticated) {
      this.pendingAuthState = authState;
      return;
    }

    // A different identity is visible before its token is ready. Retire the
    // previous account immediately, but do not assign this UID or start a
    // watcher until the auth service publishes the matching ready token.
    if (this.pendingUID !== uid || this.uid) {
      this.retireEmailSignUpsUnlessFor(uid);
      this.accountGeneration++;
      this.initAcknowledged = undefined;
      this.pendingAuthState = undefined;
      this.deferredMissingUserDocSnapshot = undefined;
      const hadCurrentUID = !!this.uid;
      this.uid = undefined;
      this.currentAuthState = undefined;
      this.pendingUID = uid;
      this.unsubscribeFromUserDoc();
      this.dropApiTokenUnlessFor(uid);
      if (hadCurrentUID) this.userChanged$.next(undefined);
    }
    this.userState$.next({
      ...authState,
      record: undefined,
      userRecordStatus: 'loading',
    });
  }

  private userDocChanged(
    userDocSnapshot: DocumentSnapshot<IUserRecord>,
    authState: ISneatAuthState,
    generation: number,
  ): void {
    // console.log(
    //   'SneatUserService.userDocChanged() => userDocSnapshot.exists:',
    //   userDocSnapshot.exists(),
    //   'authState:',
    //   authState,
    //   'userDocSnapshot:',
    //   userDocSnapshot,
    // );
    if (
      !this.isCurrentIdentity(
        authState.user?.uid ?? '',
        authState,
        generation,
      ) ||
      userDocSnapshot.ref.id !== this.uid
    ) {
      console.error(
        'userDocSnapshot.ref.id !== this.uid - Should always be equal as we unsubscribe if uid changes',
      );
      return;
    }
    // console.log('SneatUserService => userDocSnapshot.exists:', userDocSnapshot.exists)
    const authUser = authState.user;
    const recordExists = userDocSnapshot.exists();
    if (recordExists) {
      this.clearReadinessTimer();
      this.clearDeferredInit();
      this.directlyReadRecord = undefined;
      if (authUser) this.onUserRecordReady(authUser.uid);
    } else if (
      authUser?.uid === this.directlyReadRecord?.uid &&
      this.accountGeneration === this.directlyReadRecord?.accountGeneration
    ) {
      // The listener is behind a record a direct read already confirmed.
      return;
    }
    const initAcknowledged = this.initAcknowledged;
    if (
      recordExists &&
      authUser?.uid === initAcknowledged?.uid &&
      this.accountGeneration === initAcknowledged?.accountGeneration
    ) {
      this.initAcknowledged = undefined;
    }
    const userRecord: IUserRecord | null = recordExists
      ? (userDocSnapshot.data() as IUserRecord)
      : authUser
        ? { title: authUser.displayName || authUser.email || authUser.uid }
        : null;
    if (recordExists) {
      this.deferredMissingUserDocSnapshot = undefined;
    } else if (this.pendingAuthState?.user?.uid === authUser?.uid) {
      this.deferredMissingUserDocSnapshot = userDocSnapshot;
    } else {
      this.deferredMissingUserDocSnapshot = undefined;
    }
    const current = this.userState$.value;
    this.userState$.next({
      ...authState,
      record: userRecord,
      userRecordStatus: recordExists
        ? 'ready'
        : current.userRecordStatus === 'failed'
          ? 'failed'
          : 'loading',
    });
    if (
      authUser &&
      !recordExists &&
      current.userRecordStatus !== 'failed' &&
      !this.pendingAuthState &&
      !(
        this.initAcknowledged?.uid === authUser.uid &&
        this.initAcknowledged.accountGeneration === this.accountGeneration
      )
    ) {
      this.initUserRecordFromAuthUser(authUser);
    }
  }

  private initUserRecordFromAuthUser(authUser: ISneatAuthUser): void {
    const uid = authUser.uid;
    const accountGeneration = this.accountGeneration;
    if (!uid || !this.isCurrentAuthIdentity(uid, authUser, accountGeneration))
      return;
    const watchGeneration = this.watchGeneration;
    if (
      this.activeInit?.uid === uid &&
      this.activeInit.accountGeneration === accountGeneration &&
      this.activeInit.watchGeneration === watchGeneration
    ) {
      // Still unanswered, and the record is missing again after a snapshot
      // reported it ready (which cleared the bound): bound the wait again.
      if (!this.readinessTimer)
        this.armInitDispatchTimer(this.activeInit, authUser);
      return;
    }
    const planned = this.initUserRecordRequestFor(authUser);
    if (!planned) {
      this.holdInit(authUser);
      return;
    }
    this.clearDeferredInit();
    const { request, signUp } = planned;
    // One send per request at a time: an init (bounded, and retried) takes
    // over from a ready-record send still unanswered when the record went
    // missing again.
    signUp?.readySend?.unsubscribe();
    if (signUp) {
      signUp.sent = true;
      signUp.inFlight = true;
    }
    const operation: NonNullable<SneatUserService['activeInit']> = {
      uid,
      accountGeneration,
      watchGeneration,
      signUp,
    };
    this.activeInit = operation;
    // Bound the request itself, not only the wait after its acknowledgement:
    // an init_user_record that never answers would leave the account on
    // "Preparing your account…" with no Retry. Armed before subscribing, so a
    // synchronous reply clears it; the acknowledgement hands over to the
    // readiness timer in the same slot, so the two never run at once.
    this.armInitDispatchTimer(operation, authUser);
    const subscription = this.userRecordService.initUserRecord(request).subscribe({
      next: () => {
        if (this.activeInit === operation) this.activeInit = undefined;
        if (signUp) this.finishedSend(signUp);
        if (
          this.watchGeneration !== watchGeneration ||
          !this.isCurrentAuthIdentity(uid, authUser, accountGeneration) ||
          // 'ready': nothing to wait for. 'failed' (e.g. the listener errored
          // meanwhile): Retry initializes again and gets its own acknowledgement.
          this.userState$.value.userRecordStatus !== 'loading'
        )
          return;
        this.initAcknowledged = { uid, accountGeneration };
        // API acknowledgement is not readiness. Wait for the persisted snapshot,
        // but not forever: see userRecordReadinessTimeoutMs.
        this.armReadinessTimer(authUser, accountGeneration, 1);
      },
      error: (error) => {
        if (this.activeInit === operation) this.activeInit = undefined;
        this.cancelledSend(signUp);
        // Only this init's dispatch bound can be armed while it is subscribed.
        this.clearReadinessTimer();
        if (
          this.watchGeneration !== watchGeneration ||
          !this.isCurrentAuthIdentity(uid, authUser, accountGeneration) ||
          this.userState$.value.userRecordStatus === 'ready'
        )
          return;
        this.setUserRecordStatus(
          uid,
          { status: 'authenticated', user: authUser },
          'failed',
        );
        this.errorLogger.logError(error, 'Failed to initialize user record');
      },
    });
    // A synchronous reply has already cleared activeInit; keep the handle
    // only while the request is still in flight.
    if (this.activeInit === operation) operation.subscription = subscription;
  }

  /**
   * Fails an init_user_record still unanswered after
   * userRecordReadinessTimeoutMs, so Retry appears. It shares
   * armReadinessTimer's slot, and that is its scope: everything that ends the
   * wait for this init clears the slot first (the listener's teardown, which
   * every watchGeneration and accountGeneration change goes through; the
   * acknowledgement, which re-arms it for the readiness wait; an error; a
   * delivered record), so it fires only while the current listener's init is
   * unanswered and the record is still loading.
   */
  private armInitDispatchTimer(
    operation: NonNullable<SneatUserService['activeInit']>,
    authUser: ISneatAuthUser,
  ): void {
    // The slot is free here: a listener dispatches only while no init of its
    // own is in flight, acknowledged or failed, and re-arms only when free.
    this.readinessTimer = setTimeout(() => {
      this.readinessTimer = undefined;
      // Retired now, not with the listener: a snapshot reporting the record
      // missing again (after ready) must start a new init, not wait on this.
      this.activeInit = undefined;
      this.cancelledSend(operation.signUp);
      operation.subscription?.unsubscribe();
      this.setUserRecordStatus(
        operation.uid,
        { status: 'authenticated', user: authUser },
        'failed',
      );
      this.errorLogger.logError(
        new Error('init_user_record did not answer in time'),
        'Failed to initialize user record',
      );
    }, userRecordReadinessTimeoutMs);
  }

  private clearReadinessTimer(): void {
    clearTimeout(this.readinessTimer);
    this.readinessTimer = undefined;
  }

  private armReadinessTimer(
    authUser: ISneatAuthUser,
    accountGeneration: number,
    attempt: number,
  ): void {
    this.clearReadinessTimer();
    // Bound to the current listener: Retry, sign-out and identity changes all
    // replace it (unsubscribeFromUserDoc), which clears this timer and makes an
    // in-flight read from before them stale.
    const watchGeneration = this.watchGeneration;
    this.readinessTimer = setTimeout(() => {
      this.readinessTimer = undefined;
      this.readUserRecordDirectly(
        authUser,
        accountGeneration,
        watchGeneration,
        attempt,
      );
    }, userRecordReadinessTimeoutMs);
  }

  /**
   * Reads the user record with a transaction, which goes to the server rather
   * than through the listener's cache (getDocFromServer would not: it reads via
   * a snapshot listener and returns the same stale "missing" view).
   */
  private readUserRecordDirectly(
    authUser: ISneatAuthUser,
    accountGeneration: number,
    watchGeneration: number,
    attempt: number,
  ): void {
    const uid = authUser.uid;
    const isStillWaiting = () =>
      this.watchGeneration === watchGeneration &&
      this.isCurrentAuthIdentity(uid, authUser, accountGeneration) &&
      this.userState$.value.userRecordStatus === 'loading';
    if (!isStillWaiting()) return;
    const userDocRef = this.userDocRef(uid);
    runInInjectionContext(this.injector, () =>
      runTransaction(this.firestore, (tx) => tx.get(userDocRef), {
        maxAttempts: 1,
      }),
    ).then(
      (snapshot) => {
        if (!isStillWaiting()) return;
        if (snapshot.exists()) {
          this.onUserRecordReady(uid);
          this.directlyReadRecord = { uid, accountGeneration };
          this.initAcknowledged = undefined;
          this.deferredMissingUserDocSnapshot = undefined;
          this.userState$.next({
            ...this.userState$.value,
            // The latest same-UID auth state, as a listener snapshot would use.
            ...this.currentAuthState,
            record: snapshot.data() as IUserRecord,
            userRecordStatus: 'ready',
          });
          return;
        }
        this.failAfterUnconfirmedInit(
          uid,
          authUser,
          new Error('user record is missing after init_user_record succeeded'),
        );
      },
      (error) => {
        if (!isStillWaiting()) return;
        if (attempt < userRecordDirectReadAttempts) {
          // Likely offline: keep waiting on the listener and read again later.
          this.armReadinessTimer(authUser, accountGeneration, attempt + 1);
          return;
        }
        this.failAfterUnconfirmedInit(uid, authUser, error);
      },
    );
  }

  private failAfterUnconfirmedInit(
    uid: string,
    authUser: ISneatAuthUser,
    error: unknown,
  ): void {
    // Forget the acknowledgement so Retry calls init_user_record again
    // (it is idempotent) and waits for its own bounded acknowledgement.
    this.initAcknowledged = undefined;
    this.setUserRecordStatus(
      uid,
      { status: 'authenticated', user: authUser },
      'failed',
    );
    this.errorLogger.logError(error, 'User record not ready after init');
  }

  /** Retry record watch and initialization after a failed first-load attempt. */
  public retryUserRecordInitialization(): void {
    const current = this.userState$.value;
    const uid = this.uid;
    if (
      !uid ||
      current.status !== 'authenticated' ||
      current.user?.uid !== uid ||
      current.userRecordStatus !== 'failed'
    ) {
      return;
    }
    // A missing record on the new listener initializes again (idempotent), so
    // the wait is bounded again by that init's acknowledgement.
    this.initAcknowledged = undefined;
    this.userState$.next({ ...current, userRecordStatus: 'loading' });
    this.watchUserRecord(uid, current);
  }

  private isCurrentIdentity(
    uid: string,
    authState: ISneatAuthState,
    generation: number,
  ): boolean {
    return (
      !!uid &&
      this.uid === uid &&
      this.watchGeneration === generation &&
      authState.status === 'authenticated' &&
      authState.user?.uid === uid &&
      this.userState$.value.user?.uid === uid
    );
  }

  private isCurrentAuthIdentity(
    uid: string,
    authUser: ISneatAuthUser,
    accountGeneration: number,
  ): boolean {
    return (
      uid === this.uid &&
      accountGeneration === this.accountGeneration &&
      this.userState$.value.status === 'authenticated' &&
      this.userState$.value.user?.uid === uid &&
      authUser.uid === uid
    );
  }

  private setUserRecordStatus(
    uid: string,
    authState: ISneatAuthState,
    userRecordStatus: ISneatUserState['userRecordStatus'],
  ): void {
    if (
      uid !== this.uid ||
      authState.user?.uid !== uid ||
      this.userState$.value.user?.uid !== uid
    ) {
      return;
    }
    this.userState$.next({ ...this.userState$.value, userRecordStatus });
  }

  private onUserSignedOut(): void {
    this.retireEmailSignUpsUnlessFor(undefined);
    this.clearReadinessTimer();
    this.directlyReadRecord = undefined;
    this.accountGeneration++;
    this.initAcknowledged = undefined;
    this.uid = undefined;
    this.pendingUID = undefined;
    this.currentAuthState = undefined;
    this.pendingAuthState = undefined;
    this.deferredMissingUserDocSnapshot = undefined;
    this.unsubscribeFromUserDoc();
    this.dropApiTokenUnlessFor(undefined);
  }

  /**
   * Drops an API token the email sign-up form set for an account that is no
   * longer the current one, so the next account's requests (its
   * init_user_record on the public login route) never carry it.
   */
  private dropApiTokenUnlessFor(uid: string | undefined): void {
    // Optional: @sneat/api before this method satisfies the peer range.
    this.sneatApiService.clearApiAuthTokenUnlessFor?.(uid);
  }

  // private createUserRecord(userDocRef: DocumentReference, authUser: ISneatAuthUser): void {
  // 	if (this.userState$.value) {
  // 		return;
  // 	}
  // 	this.db.firestore.runTransaction(async tx => {
  // 		if (this.userState$.value) {
  // 			return undefined;
  // 		}
  // 		const u = await tx.get(userDocRef);
  // 		if (!u.exists) {
  // 			const title = authUser.displayName || authUser.email || authUser.uid;
  // 			const user: IUserRecord = authUser.email
  // 				? {title, email: authUser.email, emailVerified: authUser.emailVerified}
  // 				: {title};
  // 			await tx.set(userDocRef, user);
  // 			return user;
  // 		}
  // 		return undefined;
  // 	}).then(user => {
  // 		if (user) {
  // 			console.log('user record created:', user);
  // 		}
  // 		if (!this.userState$.value) {
  // 			const userState: ISneatUserState = {
  // 				status: AuthStatuses.authenticated,
  // 				record: user,
  // 				user: authUser,
  // 			};
  // 			this.userState$.next(userState);
  // 		}
  // 	}).catch(this.errorLogger.logErrorHandler('failed to create user record'));
  // }
}

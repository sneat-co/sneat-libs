import { SignInWithOAuthOptions } from '@capacitor-firebase/authentication/dist/esm/definitions';
import { Capacitor } from '@capacitor/core';
import {
  FirebaseAuthentication,
  SignInResult,
} from '@capacitor-firebase/authentication';
import {
  AnalyticsService,
  clearCurrentSpace,
  EnumAsUnionOfKeys,
  EnvConfigToken,
  IAnalyticsService,
  SNEAT_FIREBASE_AUTH,
  SneatUrlOperationBlocker,
} from '@sneat/core';
import { BehaviorSubject, from, Observable } from 'rxjs';
import { Injectable, inject } from '@angular/core';
import { ErrorLogger, IErrorLogger } from '@sneat/core';
import { distinctUntilChanged, shareReplay } from 'rxjs/operators';
import {
  AuthProvider,
  getAuth,
  signInWithCredential,
  User,
  UserCredential,
  UserInfo,
  GoogleAuthProvider,
  OAuthProvider,
  GithubAuthProvider,
  FacebookAuthProvider,
  signInWithEmailLink,
  signInWithCustomToken,
  signInWithPopup,
  signInWithRedirect,
  linkWithPopup,
  linkWithCredential,
  unlink,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
} from 'firebase/auth';

// TODO: fix & remove this eslint hint @nrwl/nx/enforce-module-boundaries

import { newRandomId } from '@sneat/random';
import {
  IPendingCredentialLink,
  clearPendingCredentialLink,
  credentialOfPendingLink,
  loadPendingCredentialLink,
  pendingCredentialLinkFromError,
  savePendingCredentialLink,
} from './pending-credential-link';
import {
  ISignInFailure,
  clearRedirectSignInMarkerOnBackForward,
  consumeRedirectSignInMarker,
  markRedirectSignInStarted,
  signInFailureFromError,
  silentRedirectSignInFailure,
} from './sign-in-failure';

export enum AuthStatuses {
  authenticating = 'authenticating',
  authenticated = 'authenticated',
  notAuthenticated = 'notAuthenticated',
}

export type AuthStatus = EnumAsUnionOfKeys<typeof AuthStatuses>;

/**
 * A user-visible, evidence-based session progress phase. The UI maps these to
 * friendly copy (for example “Checking your sign-in”), never SDK terminology.
 */
export type SneatAuthLoadingPhase =
  | 'checking-session'
  | 'getting-token'
  | 'ready'
  | 'failed';

export interface ISneatAuthUser extends UserInfo {
  readonly isAnonymous: boolean;
  readonly emailVerified: boolean;
  readonly providerData: readonly UserInfo[];
}

export interface ISneatAuthState {
  readonly status: AuthStatus;
  readonly loadingPhase?: SneatAuthLoadingPhase;
  readonly token?: string | null;
  readonly user?: ISneatAuthUser | null;
  readonly err?: unknown;
}

export interface ISneatEmailAuthResult {
  readonly userID: string;
  readonly token: string;
}

const initialAuthStatus = AuthStatuses.authenticating;
export const initialSneatAuthState = {
  status: initialAuthStatus,
  loadingPhase: 'checking-session' as const,
};

// The host must provide this from its authenticated route/session boundary.
// Keeping it out of the root injector is what allows public shells to render
// before Firebase Auth and Firestore are downloaded.
@Injectable()
export class SneatAuthStateService {
  private readonly errorLogger = inject<IErrorLogger>(ErrorLogger);
  private readonly analyticsService =
    inject<IAnalyticsService>(AnalyticsService);
  readonly fbAuth = inject(SNEAT_FIREBASE_AUTH);
  private readonly operationBlocker = inject(SneatUrlOperationBlocker);

  // Web OAuth sign-in strategy from the app's environment config (default popup).
  private readonly signInMethod =
    inject(EnvConfigToken, { optional: true })?.signInMethod ?? 'popup';

  private readonly id = newRandomId({ len: 5 });

  private readonly authStatus$ = new BehaviorSubject<AuthStatus>(
    initialAuthStatus,
  );
  public readonly authStatus = this.authStatus$
    .asObservable()
    .pipe(distinctUntilChanged());

  private readonly authUser$ = new BehaviorSubject<
    ISneatAuthUser | null | undefined
  >(undefined);
  public readonly authUser = this.authUser$.asObservable();

  private readonly authState$ = new BehaviorSubject<ISneatAuthState>(
    initialSneatAuthState,
  );
  public readonly authState = this.authState$.asObservable().pipe(
    // tap(v => console.log('SneatAuthStateService => SneatAuthState:', v)),
    shareReplay(1),
  );

  private tokenGeneration = 0;
  private tokenUserID?: string;

  // private readonly fbAuth: Auth;

  constructor() {
    // Back from the provider restores this page from bfcache without an app
    // boot: drop the marker so a later reload is not taken for a failure.
    clearRedirectSignInMarkerOnBackForward();
    const errorLogger = this.errorLogger;
    this.fbAuth.onIdTokenChanged({
      next: (firebaseUser) => {
        if (this.operationBlocker.isBlocked('auth')) {
          return;
        }
        const tokenGeneration = ++this.tokenGeneration;
        const status: AuthStatus = firebaseUser
          ? AuthStatuses.authenticated
          : AuthStatuses.notAuthenticated;
        if (!firebaseUser) {
          this.publishSignedOutState();
          return;
        }
        const authUser = createSneatAuthUserFromFbUser(firebaseUser);
        const current = this.authState$.value || {};
        if (current.user?.uid !== authUser?.uid) {
          this.analyticsService.identify(firebaseUser.uid);
        }
        this.authState$.next({
          ...current,
          status: AuthStatuses.authenticating,
          loadingPhase: 'getting-token',
          token: current.user?.uid === authUser?.uid ? current.token : null,
          user: authUser,
        });
        firebaseUser
          .getIdToken(false)
          .then((token) => {
            if (
              tokenGeneration !== this.tokenGeneration ||
              this.fbAuth.currentUser !== firebaseUser
            ) {
              return;
            }
            this.tokenUserID = firebaseUser.uid;
            const authUser = createSneatAuthUserFromFbUser(firebaseUser);
            const previousAuthUser = this.authUser$.value;
            if (
              previousAuthUser?.uid !== authUser?.uid ||
              previousAuthUser?.isAnonymous !== authUser?.isAnonymous
            ) {
              this.authUser$.next(authUser);
            }
            const current = this.authState$.value || {};
            this.authState$.next({
              ...current,
              status,
              loadingPhase: 'ready',
              token,
              user: authUser,
            });
            this.authStatus$.next(status); // Should be after authState$
          })
          .catch((err) => {
            if (
              tokenGeneration !== this.tokenGeneration ||
              this.fbAuth.currentUser !== firebaseUser
            ) {
              return;
            }
            const current = this.authState$.value || {};
            this.authState$.next({
              ...current,
              loadingPhase: 'failed',
              err: `fbUser.getIdToken() failed: ${err}`,
            });
            this.errorLogger.logError(err, 'Failed in fbUser.getIdToken()');
          });
      },
      error: (err) => {
        if (this.operationBlocker.isBlocked('auth')) {
          return;
        }
        const current = this.authState$.value || {};
        this.authState$.next({
          ...current,
          loadingPhase: 'failed',
          err: `fbAuth.onIdTokenChanged() failed: ${err}`,
        });
        errorLogger.logError(err, 'failed in fbAuth.onIdTokenChanged');
      },
      complete: () => void 0,
    });
    this.fbAuth.onAuthStateChanged({
      complete: () => void 0,
      next: (fbUser) => {
        if (this.operationBlocker.isBlocked('auth')) {
          return;
        }
        // console.log(
        //   `SneatAuthStateService => authStatus: ${this.authStatus$.value}; fbUser`,
        //   fbUser,
        // );
        const authUser = createSneatAuthUserFromFbUser(fbUser);
        if (!authUser) {
          ++this.tokenGeneration;
          this.publishSignedOutState();
          return;
        }
        // A later successful sign-in supersedes an earlier failure notice.
        if (!authUser.isAnonymous) this.dismissSignInFailure();
        const status = AuthStatuses.authenticated;
        if (fbUser && !fbUser.isAnonymous) {
          void this.linkPendingCredential(fbUser);
        }
        this.authUser$.next(authUser);
        this.authState$.next({
          ...this.authState$.value,
          token:
            this.tokenUserID === authUser.uid
              ? this.authState$.value.token
              : null,
          user: authUser,
          status,
          loadingPhase: 'ready',
        });
        this.authStatus$.next(status);
      },
      error: (err) => {
        if (this.operationBlocker.isBlocked('auth')) {
          return;
        }
        this.errorLogger.logError(
          err,
          'failed to retrieve Firebase auth user information',
        );
        const current = this.authState$.value || {};
        this.authState$.next({
          ...current,
          loadingPhase: 'failed',
          err: `fbAuth.onAuthStateChanged() failed: ${err}`,
        });
      },
    });
  }

  private publishSignedOutState(): void {
    clearCurrentSpace();
    this.tokenUserID = undefined;
    this.authUser$.next(null);
    this.authState$.next({
      ...this.authState$.value,
      status: AuthStatuses.notAuthenticated,
      loadingPhase: 'ready',
      token: null,
      user: null,
    });
    this.authStatus$.next(AuthStatuses.notAuthenticated);
  }

  public signOut(): Promise<void> {
    clearCurrentSpace();
    this.clearPendingCredentialLink();
    return this.fbAuth.signOut();
  }

  public signInWithToken(token: string): Promise<UserCredential> {
    return signInWithCustomToken(this.fbAuth, token);
  }

  public signInWithEmailLink(email: string): Observable<UserCredential> {
    return from(signInWithEmailLink(this.fbAuth, email));
  }

  public createUserWithEmailAndPassword(
    email: string,
    password: string,
  ): Promise<ISneatEmailAuthResult> {
    return this.toEmailAuthResult(
      createUserWithEmailAndPassword(this.fbAuth, email, password),
    );
  }

  public signInWithEmailAndPassword(
    email: string,
    password: string,
  ): Promise<ISneatEmailAuthResult> {
    return this.toEmailAuthResult(
      signInWithEmailAndPassword(this.fbAuth, email, password),
    );
  }

  private async toEmailAuthResult(
    credential: Promise<UserCredential>,
  ): Promise<ISneatEmailAuthResult> {
    const { user } = await credential;
    return {
      userID: user.uid,
      token: await user.getIdToken(),
    };
  }

  private isSigningInWith?: AuthProviderName;

  private async signInOnNativeLayer(
    authProviderID: AuthProviderID,
  ): Promise<UserCredential> {
    let signInResult: SignInResult | undefined;

    const o: SignInWithOAuthOptions = { skipNativeAuth: true };

    switch (authProviderID) {
      case 'google.com':
        signInResult = await FirebaseAuthentication.signInWithGoogle(o);
        break;
      case 'apple.com':
        signInResult = await FirebaseAuthentication.signInWithApple(o);
        break;
      case 'facebook.com':
        signInResult = await FirebaseAuthentication.signInWithFacebook(o);
        break;
      case 'microsoft.com':
        // Microsoft runs in a browser tab that shares cookies with the
        // device browser, so ask for the account chooser here too. Native
        // Google sign-in uses the device account picker and ignores custom
        // parameters.
        signInResult = await FirebaseAuthentication.signInWithMicrosoft({
          ...o,
          customParameters: [{ key: 'prompt', value: 'select_account' }],
        });
        break;
      default:
        return Promise.reject('unsupported auth provider: ' + authProviderID);
    }
    // console.log(
    //   `SneatAuthStateService.signInWith(${authProviderID}) => signed in on native layer, authenticating in webview...`,
    //   signInResult,
    // );
    // we need to authenticate on webview layer using the id token and nonce from signInResult
    const userCredential = await this.authenticateOnWebviewLayer(
      authProviderID,
      signInResult,
    );

    return Promise.resolve(userCredential);
  }

  private async authenticateOnWebviewLayer(
    authProviderID: AuthProviderID,
    signInResult: SignInResult,
  ): Promise<UserCredential> {
    const oauthProvider = new OAuthProvider(authProviderID);
    const credential = oauthProvider.credential({
      idToken: signInResult.credential?.idToken,
      accessToken: signInResult.credential?.accessToken,
      rawNonce: signInResult.credential?.nonce,
    });
    const auth = getAuth();
    const userCredential = await signInWithCredential(auth, credential);

    // Get a valid Firebase ID token that has a 'kid' header
    await userCredential.user.getIdToken();

    return Promise.resolve(userCredential);
  }

  private async signInWithWebSDK(
    authProviderID: AuthProviderID,
  ): Promise<UserCredential | undefined> {
    const authProvider = getAuthProvider(authProviderID);
    if (this.signInMethod === 'redirect') {
      // Full-page redirect; this navigates away and never resolves. The sign-in
      // is completed on return by SneatAuthenticatedLifecycle's
      // getRedirectResult() call, which reads this marker to tell a silently
      // failed return from an ordinary visit.
      markRedirectSignInStarted(authProviderID);
      try {
        await signInWithRedirect(this.fbAuth, authProvider);
      } catch (err) {
        consumeRedirectSignInMarker();
        throw err;
      }
      return undefined;
    }
    try {
      return await signInWithPopup(this.fbAuth, authProvider);
    } catch (err) {
      this.rememberPendingCredentialLink(err);
      throw err;
    }
  }

  /**
   * Keeps the credential from an `account-exists-with-different-credential`
   * error, so it is linked to the existing account as soon as the user signs
   * in the way they did before. Returns the pending link, or undefined for any
   * other error. Call it for redirect sign-in errors too.
   */
  public rememberPendingCredentialLink(
    err: unknown,
  ): IPendingCredentialLink | undefined {
    const link = pendingCredentialLinkFromError(err);
    if (link) {
      savePendingCredentialLink(link);
      this.pendingCredentialLink$.next(link);
      this.analyticsService.logEvent('pendingCredentialLinkSaved', {
        provider: link.providerId,
      });
    }
    return link;
  }

  private readonly signInFailure$ = new BehaviorSubject<
    ISignInFailure | undefined
  >(undefined);

  /**
   * The last sign-in that did not complete, for the login page to explain.
   * Undefined once dismissed or after a successful sign-in.
   */
  public readonly signInFailureChanges = this.signInFailure$.asObservable();

  /** Explains a failed sign-in attempt (popup or redirect) on the login page. */
  public reportSignInFailure(err: unknown, providerId?: string): void {
    this.signInFailure$.next(signInFailureFromError(err, providerId));
    this.analyticsService.logEvent('signInFailed', {
      provider: providerId ?? '',
      code: this.signInFailure$.value?.code ?? '',
    });
  }

  public dismissSignInFailure(): void {
    if (this.signInFailure$.value) this.signInFailure$.next(undefined);
  }

  /**
   * Call with what `getRedirectResult()` resolved. A redirect that this app
   * started, that came back with no result while nobody is signed in, did not
   * complete — usually because the browser blocked the storage Firebase needs
   * or the site's sign-in handler is misconfigured.
   */
  public onRedirectSignInResult(credential: UserCredential | null): void {
    const marker = consumeRedirectSignInMarker();
    const user = this.fbAuth.currentUser;
    if (credential || !marker || (user && !user.isAnonymous)) return;
    this.signInFailure$.next(silentRedirectSignInFailure(marker.providerId));
    this.analyticsService.logEvent('signInFailed', {
      provider: marker.providerId,
      code: 'redirect-result-empty',
    });
  }

  /**
   * Call when `getRedirectResult()` rejects. Pass `handled` when the error is
   * already explained elsewhere (e.g. a pending credential link).
   */
  public onRedirectSignInError(err: unknown, handled = false): void {
    const marker = consumeRedirectSignInMarker();
    if (!handled) this.reportSignInFailure(err, marker?.providerId);
  }

  /** The provider waiting to be linked on next sign-in, if any. */
  public get pendingCredentialLink(): IPendingCredentialLink | undefined {
    return loadPendingCredentialLink();
  }

  private readonly pendingCredentialLink$ = new BehaviorSubject<
    IPendingCredentialLink | undefined
  >(
    // Reading also purges an expired entry left from an earlier visit, so a
    // stale access token does not linger in storage.
    loadPendingCredentialLink(),
  );

  /**
   * The pending link as it changes — a redirect sign-in error is read after
   * the login page has rendered, so the page subscribes rather than reading
   * once.
   */
  public readonly pendingCredentialLinkChanges =
    this.pendingCredentialLink$.asObservable();

  private clearPendingCredentialLink(): void {
    clearPendingCredentialLink();
    if (this.pendingCredentialLink$.value) {
      this.pendingCredentialLink$.next(undefined);
    }
  }

  private async linkPendingCredential(fbUser: User): Promise<void> {
    const link = loadPendingCredentialLink();
    if (!link) {
      // Gone or expired: stop announcing it.
      this.clearPendingCredentialLink();
      return;
    }
    if (fbUser.providerData.some((p) => p.providerId === link.providerId)) {
      this.clearPendingCredentialLink();
      return;
    }
    if (
      !link.email ||
      !fbUser.email ||
      link.email.toLowerCase() !== fbUser.email.toLowerCase()
    ) {
      // Link only to the account with the same email: the one-account-per-email
      // rule means that account is the owner of the pending credential. Users
      // with no email (Telegram, phone) never qualify. Leave the link for its
      // owner; it expires on its own.
      return;
    }
    this.clearPendingCredentialLink();
    const credential = credentialOfPendingLink(link);
    if (!credential) {
      return;
    }
    try {
      const { user } = await linkWithCredential(fbUser, credential);
      if (this.fbAuth.currentUser?.uid !== user.uid) {
        // Signed out (or switched) while linking: don't resurrect the user.
        return;
      }
      const authUser = createSneatAuthUserFromFbUser(user);
      this.authUser$.next(authUser);
      this.authState$.next({ ...this.authState$.value, user: authUser });
      this.analyticsService.logEvent('pendingCredentialLinked', {
        provider: link.providerId,
      });
    } catch (err) {
      this.errorLogger.logError(
        err,
        `Failed to connect ${link.providerId} to your account`,
      );
    }
  }

  public async linkWith(
    authProviderID: AuthProviderID,
  ): Promise<UserCredential | undefined> {
    const authProvider = getAuthProvider(authProviderID);
    if (!this.fbAuth.currentUser) {
      return Promise.reject('no current user');
    }
    const userCredential = await linkWithPopup(
      this.fbAuth.currentUser,
      authProvider,
    );
    return Promise.resolve(userCredential);
  }

  public async unlinkAuthProvider(authProviderID: string): Promise<void> {
    const currentUser = this.fbAuth.currentUser;
    if (currentUser) {
      try {
        const updatedUser = await unlink(currentUser, authProviderID);
        const authUser = createSneatAuthUserFromFbUser(updatedUser);
        this.authUser$.next(authUser);
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(
          `Failed to unlink ${authProviderID} account:` + error,
        );
      }
    } else {
      return Promise.reject('No user is currently signed in.');
    }
  }

  public async signInWith(
    authProviderID: AuthProviderID,
  ): Promise<UserCredential | undefined> {
    // console.log(
    //   `SneatAuthStateService.signInWith(${authProviderID}), isSigningInWith=${this.isSigningInWith}, location.protocol=${location.protocol}`,
    // );
    this.analyticsService.logEvent('signingInWith', {
      provider: authProviderID,
    });
    try {
      if (this.isSigningInWith) {
        return Promise.reject(
          new Error(
            `a repeated call to SneatAuthStateService.signInWith(${authProviderID}) white previous sign in with ${this.isSigningInWith} is in progress`,
          ),
        );
      }

      let userCredential: UserCredential | undefined = undefined;

      if (Capacitor.isNativePlatform()) {
        userCredential = await this.signInOnNativeLayer(authProviderID);
      } else {
        userCredential = await this.signInWithWebSDK(authProviderID);
      }

      this.isSigningInWith = undefined;
      this.analyticsService.logEvent('signedInWith', {
        provider: authProviderID,
      });
      return Promise.resolve(userCredential);
    } catch (e) {
      this.isSigningInWith = undefined;
      return Promise.reject(e);
    }
  }
}

export type AuthProviderID =
  | 'apple.com'
  | 'google.com'
  | 'microsoft.com'
  | 'facebook.com'
  | 'github.com'
  | 'phone';

export type AuthProviderName =
  'Google' | 'Apple' | 'Microsoft' | 'Facebook' | 'GitHub';

/**
 * Asks the identity provider to show its account chooser instead of silently
 * reusing the account the browser last signed in with. Sneat apps on different
 * origins (e.g. sneat.app and sneat.work) share one auth domain and OAuth
 * client, and a person may use a personal account in one and a work account in
 * the other (backstage ADR 0039).
 *
 * `setCustomParameters` replaces, not merges: add any other parameter for these
 * providers to this same call, or the prompt is lost.
 */
function withAccountChooser<
  T extends GoogleAuthProvider | OAuthProvider | GithubAuthProvider,
>(provider: T): T {
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function getAuthProvider(authProviderID: AuthProviderID): AuthProvider {
  switch (authProviderID) {
    case 'google.com':
      return withAccountChooser(new GoogleAuthProvider());
    case 'apple.com':
      return new OAuthProvider('apple.com');
    //
    // https://developer.apple.com/documentation/sign_in_with_apple/incorporating-sign-in-with-apple-into-other-platforms
    // (authProvider as OAuthProvider).setCustomParameters({
    // 	// 	// Localize the Apple authentication screen in current app locale.
    // 	locale: 'en', // TODO: set locale
    // });
    case 'microsoft.com':
      return withAccountChooser(new OAuthProvider('microsoft.com'));
    case 'facebook.com': {
      const facebookAuthProvider = new FacebookAuthProvider();
      facebookAuthProvider.addScope('email');
      return facebookAuthProvider;
    }
    case 'github.com': {
      const githubAuthProvider = new GithubAuthProvider();
      githubAuthProvider.addScope('read:user');
      githubAuthProvider.addScope('user:email');
      return withAccountChooser(githubAuthProvider);
    }
    default:
      throw new Error('unsupported auth provider: ' + authProviderID);
  }
}

function createSneatAuthUserFromFbUser(
  fbUser: User | null,
): ISneatAuthUser | null {
  return (
    fbUser && {
      isAnonymous: fbUser.isAnonymous,
      emailVerified: fbUser.emailVerified,
      email: fbUser.email,
      uid: fbUser.uid,
      displayName: fbUser.displayName,
      phoneNumber: fbUser.phoneNumber,
      photoURL: fbUser.photoURL,
      providerId:
        fbUser.providerData?.length === 1 && fbUser.providerData[0]
          ? fbUser.providerData[0].providerId
          : fbUser.providerId,
      providerData: fbUser.providerData,
    }
  );
}

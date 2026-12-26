import {
  Component,
  OnInit,
  computed,
  inject,
  ChangeDetectionStrategy,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  NavController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import {
  AUTH_LOGIN_PATH,
  ILoginEventsHandler,
  ISneatAuthState,
  LoginEventsHandler,
  SneatAuthStateService,
  ISneatUserState,
  SneatUserService,
  isSneatAccountReady,
} from '@sneat/auth-core';
import { IUserRecord } from '@sneat/auth-models';
import {
  AnalyticsService,
  APP_INFO,
  clearCurrentSpace,
  currentSpacePath,
  IAnalyticsService,
  IAppInfo,
  isSpaceArchived,
  readCurrentSpace,
  SpaceTypeFamily,
} from '@sneat/core';
import { RandomIdService } from '@sneat/random';
import { ClassName, SneatBaseComponent } from '@sneat/ui';
import { combineLatest } from 'rxjs';
import { AuthPanelComponent } from './auth-panel.component';
import {
  AUTH_UI_LABELS,
  AUTH_UI_LABELS_EN,
} from '../../i18n/auth-ui-labels';
import {
  clearLoginRedirectIntent,
  consumeLoginRedirectIntent,
  LoginRedirectIntent,
} from './login-redirect-intent';
import type { AuthPanelInitialMode } from './email-login-form/email-login-form.component';
import {
  AUTH_UI_CONFIG,
  resolvePostAuthTarget,
  sanitizePostAuthTarget,
} from './auth-ui-config';

type Action = 'join' | 'refuse'; // TODO: inject provider for action descriptions/messages.

type LoginPageState =
  | 'resolving'
  | 'signed-out'
  | 'existing-ready'
  | 'existing-needs-recovery'
  | 'fresh-preparing'
  | 'switching-account'
  | 'redirecting'
  | 'navigation-failed';

@Component({
  selector: 'sneat-login',
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.scss',
  imports: [
    AuthPanelComponent,
    IonHeader,
    IonToolbar,
    IonButton,
    IonButtons,
    IonBackButton,
    IonIcon,
    IonTitle,
    IonContent,
    IonCardContent,
    IonText,
    IonCard,
    IonSpinner,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: ClassName,
      useValue: 'LoginPageComponent',
    },
    RandomIdService,
  ],
})
export class LoginPageComponent extends SneatBaseComponent implements OnInit {
  private readonly analyticsService =
    inject<IAnalyticsService>(AnalyticsService);
  private readonly route = inject(ActivatedRoute);
  private readonly navController = inject(NavController);
  private readonly userService = inject(SneatUserService);
  private readonly authStateService = inject(SneatAuthStateService);
  private readonly authUiConfig = inject(AUTH_UI_CONFIG);
  private readonly loginPath = inject(AUTH_LOGIN_PATH);
  private appInfo = inject<IAppInfo>(APP_INFO);
  protected readonly L = inject(AUTH_UI_LABELS);
  protected readonly defaultLabels = AUTH_UI_LABELS_EN;
  private readonly loginEventsHandler = inject<ILoginEventsHandler>(
    LoginEventsHandler,
    { optional: true },
  );

  protected redirectTo?: string;
  protected readonly to?: string;
  // Free-text explanation of WHY sign-in is needed, passed by the calling page
  // as query params (rendered as escaped text — never as HTML):
  //   reason       — short heading, e.g. "Sign in to create a new game"
  //   reasonDetail — optional sub-heading / one-line elaboration
  protected readonly reason?: string;
  protected readonly reasonDetail?: string;
  protected readonly action?: Action; // TODO: document possible values?
  // Optional `?mode=sign-up` or `?mode=sign-in` picks the tab the email form opens on.
  // Absent or unknown values leave the form on its default (Sign in).
  protected readonly initialMode?: AuthPanelInitialMode;

  protected readonly appTitle: string;
  protected readonly backHref: string;
  protected readonly backMode: 'spa' | 'document';
  protected readonly showSneatAccountLead: boolean;
  protected readonly supportEmail: string | null;

  private readonly authState = toSignal(this.authStateService.authState);
  private readonly userState = toSignal(this.userService.userState);

  protected readonly isAuthenticated = computed(
    () =>
      this.authState()?.status === 'authenticated' &&
      !!this.authState()?.user?.uid &&
      !this.authState()?.user?.isAnonymous,
  );
  protected readonly isAccountReady = computed(() =>
    isSneatAccountReady(this.authState(), this.userState()),
  );

  private readonly pageState = signal<LoginPageState>('resolving');
  private pageActive = false;
  private hasLeftView = false;
  private switchRequested = false;
  private cameFromExistingSession = false;
  private loginRedirectIntent?: LoginRedirectIntent;
  private switchingOutUid?: string;
  private previousRecoveryState: 'existing-ready' | 'existing-needs-recovery' =
    'existing-ready';
  private lastRedirectTarget?: string;

  protected readonly showAccountChoice = computed(() => {
    const state = this.pageState();
    return (
      (state === 'existing-ready' || state === 'existing-needs-recovery') &&
      this.isAuthenticated()
    );
  });

  // While Firebase is still resolving the session, preparing a fresh account,
  // switching accounts, or redirecting onward, show a calm spinner instead of
  // flashing the sign-in form or account-choice buttons.
  protected readonly showSpinner = computed(() => {
    const state = this.pageState();
    if (
      state === 'fresh-preparing' ||
      state === 'switching-account' ||
      state === 'redirecting'
    ) {
      return true;
    }
    return (
      this.authState()?.status === 'authenticating' &&
      this.authState()?.loadingPhase !== 'failed'
    );
  });

  protected readonly isNavigationFailed = computed(
    () => this.pageState() === 'navigation-failed',
  );

  protected readonly signedInAs = computed(() => {
    const u = this.authState()?.user;
    return u?.displayName || u?.email || u?.uid || '';
  });

  protected readonly signedInWith = computed(() => {
    const user = this.authState()?.user;
    // providerId is the current provider only when Firebase has a single
    // provider identity. Linked accounts expose a generic "firebase" value;
    // do not mistake one of their linked providers for the active session.
    const providerID = user?.providerId;
    switch (providerID) {
      case 'google.com':
        return 'Google';
      case 'microsoft.com':
        return 'Microsoft';
      case 'github.com':
        return 'GitHub';
      case 'apple.com':
        return 'Apple';
      case 'facebook.com':
        return 'Facebook';
      case 'password':
        return this.L().providerPassword;
      case 'phone':
        return this.L().providerPhone;
      default:
        return undefined;
    }
  });

  constructor() {
    super();
    const appInfo = this.appInfo;
    this.appTitle = appInfo.appTitle || 'Sneat.app';
    this.backHref = this.authUiConfig.backHref || '/';
    this.backMode = this.authUiConfig.backMode ?? 'spa';
    this.showSneatAccountLead =
      this.authUiConfig.copy?.showSneatAccountLead !== false;
    this.supportEmail =
      this.authUiConfig.copy?.supportEmail === undefined
        ? 'help@sneat.app'
        : this.authUiConfig.copy.supportEmail;

    this.to = this.route.snapshot.queryParams['to']; // should we subscribe? I believe no.
    this.reason = this.route.snapshot.queryParams['reason'];
    this.reasonDetail = this.route.snapshot.queryParams['reasonDetail'];
    const mode = this.route.snapshot.queryParams['mode'];
    this.initialMode =
      mode === 'sign-up' || mode === 'sign-in' ? mode : undefined;
    const action = location.hash.match(/[#&]action=(\w+)/);
    this.action = action?.[1] as Action;

    combineLatest([this.authStateService.authState, this.userService.userState])
      .pipe(this.takeUntilDestroyed())
      .subscribe({
        next: ([authState, userState]) =>
          this.handleAuthAndUserState(authState, userState),
        error: this.errorHandler('Failed to get user state after login'),
      });
  }

  ngOnInit(): void {
    this.enterPage();
  }

  // Ionic caches routed pages in its navigation stack. Re-enter only after the
  // view has actually left, so initial ionViewWillEnter() never resets an
  // in-flight redirect started during ngOnInit().
  ionViewWillEnter(): void {
    if (!this.hasLeftView) return;
    this.enterPage();
  }

  ionViewWillLeave(): void {
    this.pageActive = false;
    this.hasLeftView = true;
  }

  ionViewDidLeave(): void {
    this.pageActive = false;
    this.hasLeftView = true;
  }

  private enterPage(): void {
    this.pageActive = true;
    this.hasLeftView = false;
    this.cameFromExistingSession = false;
    this.switchingOutUid = undefined;
    this.lastRedirectTarget = undefined;
    this.pageState.set('resolving');
    this.loginRedirectIntent = consumeLoginRedirectIntent();
    this.switchRequested = this.route.snapshot.queryParams['switch'] === '1';
    this.refreshRedirectTarget();
    const authState = this.authState();
    const userState = this.userState();
    if (authState && userState) {
      this.handleAuthAndUserState(authState, userState);
    }
  }

  private refreshRedirectTarget(): void {
    const hashTarget = location.hash.startsWith('#/')
      ? sanitizePostAuthTarget(location.hash.substring(1), this.loginPath)
      : undefined;
    this.redirectTo =
      hashTarget ||
      sanitizePostAuthTarget(
        this.route.snapshot.queryParams['returnTo'],
        this.loginPath,
      ) ||
      sanitizePostAuthTarget(
        this.loginRedirectIntent?.returnTo,
        this.loginPath,
      );
  }

  private isSessionChecking(authState: ISneatAuthState): boolean {
    return (
      authState.status === 'authenticating' &&
      authState.loadingPhase === 'checking-session' &&
      !authState.user
    );
  }

  private hasSignedInIdentity(authState: ISneatAuthState): boolean {
    return (
      (authState.status === 'authenticated' || !!authState.user?.uid) &&
      authState.loadingPhase !== 'failed' &&
      authState.user?.isAnonymous !== true
    );
  }

  private isSignedOut(authState: ISneatAuthState): boolean {
    return (
      authState.status === 'notAuthenticated' ||
      authState.user?.isAnonymous === true
    );
  }

  private handleAuthAndUserState(
    authState: ISneatAuthState,
    userState: ISneatUserState,
  ): void {
    if (!this.pageActive) return;

    const state = this.pageState();
    if (state === 'redirecting' || state === 'navigation-failed') {
      return;
    }

    if (state === 'switching-account') {
      // Ignore stale emissions for the outgoing identity while signOut settles.
      if (this.isSignedOut(authState)) {
        this.switchingOutUid = undefined;
        this.switchRequested = false;
        this.cameFromExistingSession = false;
        this.pageState.set('signed-out');
      } else if (
        this.hasSignedInIdentity(authState) &&
        authState.user?.uid &&
        authState.user.uid !== this.switchingOutUid
      ) {
        // Signed directly into a different account before an intermediate
        // notAuthenticated emission was observed.
        this.switchingOutUid = undefined;
        this.switchRequested = false;
        this.cameFromExistingSession = false;
        this.handleFreshSignInProgress(authState, userState);
      }
      return;
    }

    const ready = isSneatAccountReady(authState, userState);
    const failed =
      authState.loadingPhase === 'failed' ||
      userState.userRecordStatus === 'failed';

    if (state === 'resolving') {
      if (this.isSessionChecking(authState)) return;

      if (!this.hasSignedInIdentity(authState)) {
        this.pageState.set('signed-out');
        return;
      }

      if (this.loginRedirectIntent) {
        this.cameFromExistingSession = false;
        this.handleFreshSignInProgress(authState, userState);
        return;
      }

      if (this.authUiConfig.autoContinueExistingSession && !this.switchRequested) {
        this.cameFromExistingSession = true;
        if (ready && userState.record) {
          this.beginRedirect(userState.record);
        } else if (failed) {
          this.pageState.set('existing-needs-recovery');
        } else {
          this.pageState.set('fresh-preparing');
        }
        return;
      }

      this.pageState.set(ready ? 'existing-ready' : 'existing-needs-recovery');
      return;
    }

    if (state === 'signed-out') {
      if (
        authState.status === 'authenticated' ||
        (!!authState.user?.uid &&
          !authState.user.isAnonymous &&
          authState.loadingPhase !== 'failed')
      ) {
        this.switchRequested = false;
        this.cameFromExistingSession = false;
        this.handleFreshSignInProgress(authState, userState);
      }
      return;
    }

    if (state === 'fresh-preparing') {
      if (this.isSignedOut(authState)) {
        this.cameFromExistingSession = false;
        this.pageState.set('signed-out');
        return;
      }
      this.handleFreshSignInProgress(authState, userState);
      return;
    }

    if (state === 'existing-ready' || state === 'existing-needs-recovery') {
      if (this.isSignedOut(authState)) {
        this.pageState.set('signed-out');
        return;
      }
      if (
        ready &&
        userState.record &&
        this.authUiConfig.autoContinueExistingSession &&
        !this.switchRequested
      ) {
        this.beginRedirect(userState.record);
        return;
      }
      this.pageState.set(ready ? 'existing-ready' : 'existing-needs-recovery');
    }
  }

  private handleFreshSignInProgress(
    authState: ISneatAuthState,
    userState: ISneatUserState,
  ): void {
    if (isSneatAccountReady(authState, userState) && userState.record) {
      this.beginRedirect(userState.record);
      return;
    }
    if (
      authState.loadingPhase === 'failed' ||
      userState.userRecordStatus === 'failed'
    ) {
      this.pageState.set(
        this.cameFromExistingSession ? 'existing-needs-recovery' : 'signed-out',
      );
      return;
    }
    this.pageState.set('fresh-preparing');
  }

  private resolveDestination(userRecord?: IUserRecord): string {
    return resolvePostAuthTarget({
      explicitReturnTo: this.redirectTo,
      config: this.authUiConfig,
      loginPath: this.loginPath,
      userRecord,
      defaultFallback: (record) => this.defaultSneatDestination(record),
    });
  }

  private defaultSneatDestination(userRecord?: IUserRecord): string {
    // Fall back to the persisted current space so it is restored after login,
    // but only if the user actually has access to it and it is not archived.
    const space = readCurrentSpace();
    const hasAccess =
      !!space &&
      !!userRecord &&
      (userRecord.spaceIDs?.includes(space.id) ||
        (!!userRecord.spaces && space.id in userRecord.spaces));
    const canRestore =
      hasAccess && !isSpaceArchived(userRecord.spaces?.[space.id]);
    if (space && !canRestore) {
      clearCurrentSpace();
    }
    const activePath = canRestore ? currentSpacePath() : undefined;
    const family = Object.entries(userRecord?.spaces || {}).find(
      ([, brief]) => brief.type === SpaceTypeFamily && !isSpaceArchived(brief),
    );
    const familyPath = family
      ? `/space/${SpaceTypeFamily}/${family[0]}`
      : undefined;
    return activePath || familyPath || '/';
  }

  private beginRedirect(userRecord?: IUserRecord): void {
    clearLoginRedirectIntent();
    this.loginRedirectIntent = undefined;
    this.switchRequested = false;
    const target = this.resolveDestination(userRecord);
    this.lastRedirectTarget = target;
    this.pageState.set('redirecting');
    this.navController
      .navigateRoot(target)
      .then((navigated) => {
        if (navigated === false && this.pageActive) {
          this.pageState.set('navigation-failed');
        }
      })
      .catch((err) => {
        if (this.pageActive) {
          this.pageState.set('navigation-failed');
        }
        this.errorLogger.logError(err, 'Failed to navigate back to ' + target);
      });
  }

  // Proceed into the app from the "already signed in" panel.
  protected continueToApp(): void {
    if (!this.showAccountChoice() || !this.isAccountReady()) return;
    this.beginRedirect(this.userState()?.record ?? undefined);
  }

  protected retryNavigation(): void {
    if (this.pageState() !== 'navigation-failed') return;
    const target =
      this.lastRedirectTarget ??
      this.resolveDestination(this.userState()?.record ?? undefined);
    this.lastRedirectTarget = target;
    this.pageState.set('redirecting');
    this.navController
      .navigateRoot(target)
      .then((navigated) => {
        if (navigated === false && this.pageActive) {
          this.pageState.set('navigation-failed');
        }
      })
      .catch((err) => {
        if (this.pageActive) {
          this.pageState.set('navigation-failed');
        }
        this.errorLogger.logError(err, 'Failed to navigate to ' + target);
      });
  }

  // Sign out so the sign-in form is shown again (e.g. to log in as someone else).
  protected reLogin(): void {
    this.previousRecoveryState = this.isAccountReady()
      ? 'existing-ready'
      : 'existing-needs-recovery';
    this.switchingOutUid = this.authState()?.user?.uid;
    this.switchRequested = false;
    clearCurrentSpace();
    this.pageState.set('switching-account');
    this.authStateService.signOut().catch((err) => {
      this.switchingOutUid = undefined;
      if (this.pageActive && this.pageState() === 'switching-account') {
        this.pageState.set(this.previousRecoveryState);
      }
      this.errorLogger.logError(err, 'Failed to sign out for re-login');
    });
  }

  private errorHandler(
    m: string,
    eventName?: string,
    eventParams?: Record<string, string>,
  ): (err: unknown) => void {
    return (err) => this.handleError(err, m, eventName, eventParams);
  }

  private handleError(
    err: unknown,
    m: string,
    eventName?: string,
    eventParams?: Record<string, string>,
  ): void {
    if (eventName) {
      this.analyticsService.logEvent(eventName, eventParams);
    }
    this.errorLogger.logError(err, m, {
      report: !(err as { code: unknown }).code,
    });
  }
}

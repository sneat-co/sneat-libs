import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonText,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';
import {
  AUTH_LOGIN_PATH,
  SneatAuthStateService,
  SneatUserService,
  isSneatAccountReady,
} from '@sneat/auth-core';
import { IUserRecord } from '@sneat/auth-models';
import { Subscription, combineLatest, defer } from 'rxjs';
import {
  AUTH_UI_CONFIG,
  resolvePostAuthTarget,
  sanitizePostAuthTarget,
} from '../login-page/auth-ui-config';
import { AUTH_UI_LABELS, AUTH_UI_LABELS_EN } from '../../i18n/auth-ui-labels';

@Component({
  selector: 'sneat-sign-in-from-email-link-page',
  templateUrl: 'sign-in-from-email-link-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    IonBackButton,
    IonButtons,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonCard,
    IonCardContent,
    IonItem,
    IonInput,
    IonButton,
    IonText,
  ],
})
export class SignInFromEmailLinkPageComponent {
  protected readonly L = inject(AUTH_UI_LABELS);
  protected readonly loginPath = inject(AUTH_LOGIN_PATH);
  protected readonly defaultLabels = AUTH_UI_LABELS_EN;
  private readonly route = inject(ActivatedRoute);
  private readonly authStateService = inject(SneatAuthStateService);
  private readonly injector = inject(Injector);
  private readonly authUiConfig = inject(AUTH_UI_CONFIG);
  private readonly navController = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);
  private userService?: SneatUserService;

  protected readonly email = signal('');
  protected readonly emailFromStorage = signal(false);
  protected readonly signInFailed = signal(false);
  protected readonly phase = signal<
    | 'confirm-email'
    | 'signing'
    | 'preparing-account'
    | 'account-setup-failed'
    | 'navigating'
    | 'navigation-failed'
  >('confirm-email');
  protected readonly validEmail = computed(() =>
    /^[^\s@]+@[^\s@]+$/.test(this.email().trim()),
  );
  private readonly returnTo = sanitizePostAuthTarget(
    this.route.snapshot.queryParamMap.get('returnTo'),
    this.loginPath,
  );
  protected readonly loginQueryParams = this.returnTo
    ? { returnTo: this.returnTo }
    : undefined;
  private readyUserRecord?: IUserRecord;
  private readinessSub?: Subscription;

  constructor() {
    this.destroyRef.onDestroy(() => this.readinessSub?.unsubscribe());
    // Browser privacy settings can block localStorage. The form still accepts a typed address.
    try {
      this.email.set(globalThis.localStorage?.getItem('emailForSignIn') || '');
    } catch {
      // Continue with the empty field.
    }
    if (this.validEmail()) {
      this.emailFromStorage.set(true);
      this.signIn();
    }
  }

  protected updateEmail(value: string | null | undefined): void {
    this.email.set(value ?? '');
    this.signInFailed.set(false);
  }

  public signIn(): void {
    if (this.phase() !== 'confirm-email' || !this.validEmail()) return;
    const email = this.email().trim();
    this.signInFailed.set(false);
    this.phase.set('signing');
    defer(() => this.authStateService.signInWithEmailLink(email))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.waitForAccountReadiness(),
        error: () => {
          this.phase.set('confirm-email');
          this.emailFromStorage.set(false);
          this.signInFailed.set(true);
        },
      });
  }

  private waitForAccountReadiness(): void {
    const auth$ = this.authStateService.authState;
    if (!auth$) {
      void this.continueToDestination();
      return;
    }
    this.userService ??=
      this.injector.get(SneatUserService, null, { optional: true }) ??
      undefined;
    const user$ = this.userService?.userState;
    if (!user$) {
      void this.continueToDestination();
      return;
    }
    this.readinessSub?.unsubscribe();
    this.phase.set('preparing-account');
    this.readinessSub = combineLatest([auth$, user$])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([authState, userState]) => {
        if (isSneatAccountReady(authState, userState)) {
          this.readyUserRecord = userState.record ?? undefined;
          this.readinessSub?.unsubscribe();
          this.readinessSub = undefined;
          void this.continueToDestination();
          return;
        }
        if (
          authState.loadingPhase === 'failed' ||
          userState.userRecordStatus === 'failed'
        ) {
          this.phase.set('account-setup-failed');
        }
      });
  }

  protected retryAccountSetup(): void {
    this.userService?.retryUserRecordInitialization?.();
    this.waitForAccountReadiness();
  }

  protected async continueToDestination(): Promise<void> {
    this.phase.set('navigating');
    const target = resolvePostAuthTarget({
      explicitReturnTo: this.returnTo,
      config: this.authUiConfig,
      loginPath: this.loginPath,
      userRecord: this.readyUserRecord,
      defaultFallback: () => '/',
    });
    try {
      if (await this.navController.navigateRoot(target)) return;
    } catch {
      // Show a navigation retry; the email link was already used successfully.
    }
    this.phase.set('navigation-failed');
  }
}

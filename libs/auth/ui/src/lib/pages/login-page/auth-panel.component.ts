import {
  AuthProviderButtonsComponent,
  OAUTH_PROVIDER_IDS,
  OAuthProviderId,
  OAuthProviderLabels,
} from '@sneat/auth-ui/provider-buttons';
import { defineSneatSignIn, type SneatSignInActions } from '@sneat/auth-ui/web-component';
import { NgTemplateOutlet } from '@angular/common';
import {
  CUSTOM_ELEMENTS_SCHEMA,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  OnInit,
  Output,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import {
  AuthProviderID,
  AuthStatuses,
  ISignInFailure,
  ISneatAuthState,
  SneatAuthStateService,
  SneatUserService,
  authProviderTitle,
  isAccountExistsWithDifferentCredential,
  isSignInCancelled,
  isSneatAccountReady,
} from '@sneat/auth-core';
import { ErrorLogger, IErrorLogger } from '@sneat/core';
import { UserCredential } from 'firebase/auth';
import {
  IonButton,
  IonCard,
  IonCol,
  IonGrid,
  IonIcon,
  IonItemDivider,
  IonLabel,
  IonRow,
  IonSpinner,
  IonText,
} from '@ionic/angular';
import {
  AuthPanelInitialMode,
  EmailFormSigningWith,
  EmailLoginFormComponent,
} from './email-login-form/email-login-form.component';
import { LoginWithTelegramComponent } from './login-with-telegram.component';
import { safeAuthReturnPath } from './safe-auth-return-path';
import { SignInFailureNoticeComponent } from './sign-in-failure-notice.component';
import {
  clearLoginRedirectIntent,
  markLoginRedirectIntent,
} from './login-redirect-intent';
import { combineLatest } from 'rxjs';
import { AUTH_PANEL_UI_CONFIG } from './auth-panel-ui-config';
import { AUTH_UI_LABELS, AUTH_UI_LABELS_EN } from '../../i18n/auth-ui-labels';

import { RandomIdService } from '@sneat/random';

export interface AuthPanelAccountReadyChange {
  readonly uid?: string;
  readonly ready: boolean;
}

/** Shared auth methods without page-shell or navigation side effects. */
const OAUTH_PROVIDER_NAMES: Readonly<Record<OAuthProviderId, string>> = {
  'google.com': 'Google',
  'apple.com': 'Apple',
  'microsoft.com': 'Microsoft',
  'facebook.com': 'Facebook',
  'github.com': 'GitHub',
};

@Component({
  selector: 'sneat-auth-panel',
  templateUrl: './auth-panel.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    AuthProviderButtonsComponent,
    EmailLoginFormComponent,
    LoginWithTelegramComponent,
    SignInFailureNoticeComponent,
    IonButton,
    IonCard,
    IonCol,
    IonGrid,
    IonIcon,
    IonItemDivider,
    IonLabel,
    IonRow,
    IonSpinner,
    IonText,
  ],
  providers: [RandomIdService],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class AuthPanelComponent implements OnInit {
  protected readonly uiConfig = inject(AUTH_PANEL_UI_CONFIG);
  protected readonly useWebComponentProviders =
    this.uiConfig.useWebComponentProviders !== false;
  protected readonly L = inject(AUTH_UI_LABELS);
  protected providerVisible(provider: AuthProviderID | 'telegram'): boolean {
    return this.uiConfig.quickLoginProviders?.includes(provider) ?? true;
  }

  readonly returnTo = input<string | undefined>();
  readonly initialMode = input<AuthPanelInitialMode | undefined>();
  readonly showIntro = input(true);
  readonly showCredentials = input(true);
  @Output() readonly accountReadyChange =
    new EventEmitter<AuthPanelAccountReadyChange>();

  protected readonly signingWith = signal<
    AuthProviderID | EmailFormSigningWith | undefined
  >(undefined);
  protected readonly oauthProviders = OAUTH_PROVIDER_IDS.filter((provider) =>
    this.providerVisible(provider),
  );
  protected readonly oauthProviderAttribute = this.oauthProviders.join(',');
  protected readonly oauthActions: SneatSignInActions = {
    signInWithProvider: (provider) => this.loginWith(provider),
  };
  /** "Login with Google" etc. in the current language (brand names stay). */
  protected readonly oauthLabels = computed<OAuthProviderLabels>(() => {
    const L = this.L();
    return Object.fromEntries(
      OAUTH_PROVIDER_IDS.map((id) => [
        id,
        L.loginWith(OAUTH_PROVIDER_NAMES[id]),
      ]),
    );
  });
  protected readonly webOAuthLabels = computed(() =>
    this.L() === AUTH_UI_LABELS_EN ? {} : this.oauthLabels(),
  );
  /**
   * "<b>me@example.com</b> already has an account." in the current language:
   * the text before and after the bold email.
   */
  protected readonly pendingLinkEmailParts = computed(() => {
    const marker = '\u0000';
    const [before, after = ''] = this.L()
      .pendingLinkHasAccount(marker)
      .split(marker);
    return { before, after };
  });
  protected readonly oauthSigningWith = computed(() =>
    OAUTH_PROVIDER_IDS.find((provider) => provider === this.signingWith()),
  );
  /** The email form owns its pending UI. Guard only the provider actions while it runs. */
  protected readonly webOAuthActions = computed(() =>
    this.signingWith() && !this.oauthSigningWith()
      ? undefined
      : this.oauthActions,
  );
  protected readonly authRecoveryNeeded = signal(false);
  /** A sign-in that did not complete, explained above the sign-in methods. */
  protected readonly signInFailure = signal<ISignInFailure | undefined>(
    undefined,
  );
  protected readonly canRetrySignIn = computed(() => {
    const providerId = this.signInFailure()?.providerId;
    return this.oauthProviders.some((p) => p === providerId);
  });
  /**
   * Set when sign-in hit an email that already has an account: names the
   * provider that will be connected once the user signs in the usual way.
   */
  protected readonly pendingLink = signal<
    | {
        readonly provider: string;
        readonly email?: string;
        /** False when no credential could be kept to link later. */
        readonly autoLink: boolean;
      }
    | undefined
  >(undefined);
  protected readonly recordState = signal<
    'signed-out' | 'loading' | 'ready' | 'failed'
  >('loading');
  protected readonly showTelegram =
    !Capacitor.isNativePlatform() && this.providerVisible('telegram');
  protected readonly safeReturnTo = computed(() =>
    safeAuthReturnPath(this.returnTo()),
  );
  protected readonly ssoQueryParams = computed(() => {
    const returnTo = this.safeReturnTo();
    return returnTo ? { returnTo } : undefined;
  });

  private readonly authStateService = inject(SneatAuthStateService);
  private readonly userService = inject(SneatUserService);
  private readonly errorLogger = inject<IErrorLogger>(ErrorLogger);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    if (this.useWebComponentProviders) {
      defineSneatSignIn();
    }
    // The notice is about this visit to the sign-in form: don't replay it
    // when the user comes back to it later.
    this.destroyRef.onDestroy(() =>
      this.authStateService.dismissSignInFailure(),
    );
  }

  ngOnInit(): void {
    // A failed redirect sign-in is detected after this panel renders.
    this.authStateService.signInFailureChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((failure) => this.signInFailure.set(failure));
    // A redirect sign-in that hit an existing account is read after this
    // page renders, so follow the pending link rather than reading it once.
    this.authStateService.pendingCredentialLinkChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((link) => {
        if (link) {
          this.pendingLink.set({
            provider: authProviderTitle(link.providerId),
            email: link.email,
            autoLink: true,
          });
        }
      });
    // This initial BehaviorSubject value is emitted after inputs and output
    // listeners are connected. Consumers can gate account-dependent work until
    // the matching user record is ready, even when auth resolved before mount.
    combineLatest([this.authStateService.authState, this.userService.userState])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([authState, userState]) => {
        const uid = authState.user?.uid;
        const authRecoveryNeeded = authState.loadingPhase === 'failed';
        const sameIdentity =
          !!uid &&
          userState.status === 'authenticated' &&
          userState.user?.uid === uid &&
          !userState.user.isAnonymous;
        const ready = isSneatAccountReady(authState, userState);
        const failed =
          !authRecoveryNeeded &&
          authState.status === 'authenticated' &&
          !authState.user?.isAnonymous &&
          sameIdentity &&
          userState.userRecordStatus === 'failed';
        const signedOut =
          authState.status === 'notAuthenticated' ||
          authState.user?.isAnonymous === true;
        this.authRecoveryNeeded.set(authRecoveryNeeded);
        this.recordState.set(
          ready
            ? 'ready'
            : failed
              ? 'failed'
              : signedOut || authRecoveryNeeded
                ? 'signed-out'
                : 'loading',
        );
        if (
          ready ||
          authRecoveryNeeded ||
          authState.status === 'notAuthenticated'
        ) {
          this.signingWith.set(undefined);
        }
        this.accountReadyChange.emit({
          uid,
          ready,
        });
      });
  }

  protected retrySignIn(): void {
    const providerId = this.signInFailure()?.providerId;
    const provider = this.oauthProviders.find((p) => p === providerId);
    if (provider) void this.loginWith(provider);
  }

  protected dismissSignInFailure(): void {
    this.authStateService.dismissSignInFailure();
  }

  protected retryUserRecordInitialization(): void {
    this.userService.retryUserRecordInitialization();
  }

  protected onEmailFormStatusChanged(signingWith?: EmailFormSigningWith): void {
    this.signingWith.set(signingWith);
  }

  protected async loginWith(provider: AuthProviderID): Promise<void> {
    if (this.useWebComponentProviders && this.signingWith()) return;
    this.signingWith.set(provider);
    this.authStateService.dismissSignInFailure();
    markLoginRedirectIntent(this.safeReturnTo());
    try {
      await this.authStateService.signInWith(provider);
      clearLoginRedirectIntent();
    } catch (error) {
      clearLoginRedirectIntent();
      this.signingWith.set(undefined);
      if (isAccountExistsWithDifferentCredential(error)) {
        // A pending link for another provider (an earlier attempt) is not
        // this one: say how to connect this provider by hand.
        if (
          this.authStateService.pendingCredentialLink?.providerId !== provider
        ) {
          this.pendingLink.set({
            provider: authProviderTitle(provider),
            autoLink: false,
          });
        }
        return;
      }
      const message = (error as { errorMessage?: string }).errorMessage;
      if (
        message !== 'The user canceled the sign-in flow.' &&
        !message?.includes(
          'com.apple.AuthenticationServices.AuthorizationError error 1001.',
        ) &&
        !isSignInCancelled(error)
      ) {
        this.errorLogger.logError(error, `Failed to sign-in with ${provider}`);
        // Say why the user is still here, not only in the console.
        this.authStateService.reportSignInFailure(error, provider);
      }
      this.signingWith.set(undefined);
    }
  }

  protected onLoggedIn(userCredential: UserCredential): void {
    this.signingWith.set(undefined);
    if (!userCredential.user) return;
    if (userCredential.user.email) {
      const previousEmail = localStorage.getItem('emailForSignIn') || '';
      if (!previousEmail) {
        localStorage.setItem('emailForSignIn', userCredential.user.email);
      }
    }
    const authState: ISneatAuthState = {
      status: AuthStatuses.authenticated,
      user: userCredential.user,
    };
    this.userService.onUserSignedIn(authState);
  }
}

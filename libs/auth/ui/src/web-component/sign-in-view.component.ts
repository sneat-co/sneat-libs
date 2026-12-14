import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import {
  logoApple,
  logoFacebook,
  logoGithub,
  logoGoogle,
  logoWindows,
} from 'ionicons/icons';
import type {
  OAuthProviderId,
  OAuthProviderLabels,
  SneatSignInActions,
  SneatSignInInitialMode,
} from './sign-in-contract';
import {
  resolveSignInLabels,
  type SignInLabel,
  type SneatSignInLabels,
} from './sign-in-labels';
import {
  authErrorCode,
  safeAuthMessage,
  type SignInOperation,
} from './sign-in-messages';

type EmailMode = Exclude<SignInOperation, 'provider'>;

const providers: Record<OAuthProviderId, { name: string; icon: string }> = {
  'google.com': { name: 'Google', icon: logoGoogle },
  'apple.com': { name: 'Apple', icon: logoApple },
  'microsoft.com': { name: 'Microsoft', icon: logoWindows },
  'facebook.com': { name: 'Facebook', icon: logoFacebook },
  'github.com': { name: 'GitHub', icon: logoGithub },
};

// Ionicons provides these marks as trusted local SVG data URLs. Bind the path
// data into SVG elements so strict sites require no data: image allowance.
const providerMarks = Object.fromEntries(
  Object.entries(providers).map(([id, { icon }]) => [
    id,
    Array.from(
      icon.matchAll(/<path\b[^>]* d='([^']+)'[^>]*>/g),
      ([tag, path]) => ({
        path,
        fillRule: tag.includes("fill-rule='evenodd'") ? 'evenodd' : 'nonzero',
      }),
    ),
  ]),
) as Record<OAuthProviderId, { path: string; fillRule: string }[]>;

const initialModes: Record<SneatSignInInitialMode, EmailMode> = {
  'sign-in': 'login',
  'sign-up': 'signup',
  'request-email-link': 'request-link',
  'complete-email-link': 'complete-link',
};

const submitLabels: Record<EmailMode, SignInLabel> = {
  login: 'signIn',
  signup: 'signUp',
  reset: 'resetPassword',
  'request-link': 'requestLink',
  'complete-link': 'completeLink',
};

const progressLabels: Record<SignInOperation, SignInLabel> = {
  provider: 'signingIn',
  login: 'signingIn',
  signup: 'signingUp',
  reset: 'resetting',
  'request-link': 'requestingLink',
  'complete-link': 'signingIn',
};

const confirmationLabels: Partial<Record<SignInOperation, SignInLabel>> = {
  reset: 'resetConfirmation',
  'request-link': 'linkConfirmation',
};

type EmailAction = (
  email: string,
  password: string,
  signal: AbortSignal,
) => Promise<unknown>;

function emailOnlyAction(
  action:
    ((email: string, signal: AbortSignal) => Promise<unknown>) | undefined,
): EmailAction | undefined {
  return action && ((email, _password, signal) => action(email, signal));
}

@Component({
  selector: 'sneat-sign-in-view',
  templateUrl: './sign-in-view.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignInViewComponent implements OnDestroy {
  readonly providers = input<readonly OAuthProviderId[]>([]);
  readonly providerLabels = input<OAuthProviderLabels>({});
  readonly actions = input<SneatSignInActions>();
  readonly emailEnabled = input(false);
  readonly managedEmail = input(false);
  readonly cancelable = input(false);
  readonly disabled = input(false);
  readonly busyLabel = input<string>();
  readonly providersLabel = input<string>();
  readonly separatorLabel = input<string>();
  readonly lang = input('en');
  readonly labels = input<Partial<SneatSignInLabels>>({});
  readonly initialMode = input<SneatSignInInitialMode>('sign-in');
  readonly initialEmail = input('');

  protected readonly text = computed(() =>
    resolveSignInLabels(this.lang(), this.labels()),
  );
  protected readonly mode = linkedSignal<EmailMode>(
    () => initialModes[this.initialMode()],
  );
  protected readonly status = signal<SignInLabel | undefined>(undefined);
  protected readonly error = signal<SignInLabel | undefined>(undefined);
  protected readonly errorMessage = computed(() => {
    const error = this.error();
    return error ? this.text()[error] : '';
  });
  protected readonly busy = signal<SignInOperation | undefined>(undefined);
  protected readonly managedEmailInert = computed(
    () => this.disabled() || this.busy() === 'provider',
  );
  protected readonly emailError = signal<SignInLabel | undefined>(undefined);
  protected readonly passwordError = signal<SignInLabel | undefined>(undefined);
  protected readonly needsPassword = computed(
    () => this.mode() === 'login' || this.mode() === 'signup',
  );
  protected readonly submitLabel = computed(
    () => this.text()[submitLabels[this.mode()]],
  );
  protected readonly statusMessage = computed(() => {
    const status = this.status();
    if (!status) return '';
    return this.busy() === 'provider' && status === 'signingIn'
      ? (this.busyLabel() ?? this.text()[status])
      : this.text()[status];
  });
  protected readonly emailAction = computed<EmailAction | undefined>(() => {
    const actions = this.actions();
    switch (this.mode()) {
      case 'login':
        return actions?.signInWithEmail;
      case 'signup':
        return actions?.signUpWithEmail;
      case 'reset':
        return emailOnlyAction(actions?.resetPassword);
      case 'request-link':
        return emailOnlyAction(actions?.requestEmailSignInLink);
      case 'complete-link':
        return emailOnlyAction(actions?.completeEmailSignInLink);
    }
  });
  private readonly credentials =
    viewChild<ElementRef<HTMLFormElement>>('credentials');
  protected readonly providerButtons = computed(() =>
    this.providers().map((id) => {
      const { name } = providers[id];
      const customLabel = this.providerLabels()[id];
      return {
        id,
        mark: providerMarks[id],
        label:
          typeof customLabel === 'string' &&
          customLabel.length <= 160 &&
          customLabel.trim()
            ? customLabel.trim()
            : this.text().providerButton.replace('{provider}', name),
      };
    }),
  );
  private attempt?: AbortController;
  private attemptControl?: HTMLElement;

  ngOnDestroy(): void {
    this.attempt?.abort();
  }

  protected changeMode(mode: EmailMode, email: HTMLInputElement): void {
    if (this.busy() || this.disabled()) return;
    const password = email.form?.querySelector<HTMLInputElement>(
      'input[type=password]',
    );
    if (password) password.value = '';
    this.mode.set(mode);
    this.clearFeedback();
    email.focus();
  }

  protected onEmailInput(): void {
    this.emailError.set(undefined);
    this.clearStatus();
  }

  protected onPasswordInput(): void {
    this.passwordError.set(undefined);
    this.clearStatus();
  }

  private clearStatus(): void {
    this.status.set(undefined);
    this.error.set(undefined);
  }

  private clearFeedback(): void {
    this.clearStatus();
    this.emailError.set(undefined);
    this.passwordError.set(undefined);
  }

  protected providerSignIn(
    id: OAuthProviderId,
    button: HTMLButtonElement,
  ): void {
    const action = this.actions()?.signInWithProvider;
    if (action)
      void this.run('provider', (signal) => action(id, signal), button);
  }

  protected submit(event: SubmitEvent, email: HTMLInputElement): void {
    event.preventDefault();
    if (this.busy() || this.disabled()) return;
    const form = event.target as HTMLFormElement;
    const control = event.submitter ?? email;
    const password = form.querySelector<HTMLInputElement>(
      'input[type=password]',
    );
    this.clearFeedback();
    if (!email.validity.valid) {
      this.emailError.set('invalidEmail');
      email.focus();
      return;
    }
    const mode = this.mode();
    if (
      password &&
      (!password.value || (mode === 'signup' && password.value.length < 6))
    ) {
      this.passwordError.set(
        mode === 'signup' ? 'passwordHint' : 'missingPassword',
      );
      password.focus();
      return;
    }
    const action = this.emailAction();
    if (!action) return;
    void this.run(
      mode,
      (signal) => action(email.value.trim(), password?.value ?? '', signal),
      control,
      { email, password },
    );
  }

  protected cancel(): void {
    // The cancel control disappears on settlement. Return to the triggering control.
    this.attemptControl?.focus();
    this.attempt?.abort();
  }

  private async run(
    operation: SignInOperation,
    action: (signal: AbortSignal) => Promise<unknown>,
    control: HTMLElement,
    fields?: { email: HTMLInputElement; password: HTMLInputElement | null },
  ): Promise<void> {
    if (this.attempt || this.disabled()) return;
    this.clearFeedback();
    const attempt = new AbortController();
    this.attempt = attempt;
    this.attemptControl = control;
    this.busy.set(operation);
    this.status.set(progressLabels[operation]);
    const confirmation = confirmationLabels[operation];
    const timeout = this.cancelable()
      ? setTimeout(
          () => attempt.abort(new DOMException('Timed out', 'TimeoutError')),
          operation === 'provider' ? 120_000 : 25_000,
        )
      : undefined;
    const stopped = new Promise<never>((_, reject) => {
      attempt.signal.addEventListener(
        'abort',
        () => reject(attempt.signal.reason),
        { once: true },
      );
    });
    try {
      // Invoke the popup synchronously within the click's user-activation window.
      await Promise.race([action(attempt.signal), stopped]);
      this.status.set(confirmation);
      if (!confirmation) {
        this.credentials()?.nativeElement.reset();
        if (operation !== 'complete-link') this.mode.set('login');
      }
    } catch (error) {
      this.status.set(undefined);
      if (attempt.signal.aborted) {
        this.status.set(
          error instanceof DOMException && error.name === 'TimeoutError'
            ? 'timedOut'
            : 'stopped',
        );
      } else {
        const code = authErrorCode(error);
        if (confirmation && code === 'auth/user-not-found') {
          this.status.set(confirmation);
        } else {
          const message = safeAuthMessage(code, operation);
          if (message === 'invalidEmail' && fields?.email) {
            this.emailError.set(message);
            this.focusFailedField(control, fields.email);
          } else if (message === 'weakPassword' && fields?.password) {
            this.passwordError.set(message);
            this.focusFailedField(control, fields.password);
          } else {
            this.error.set(message);
          }
        }
      }
    } finally {
      clearTimeout(timeout);
      this.attempt = undefined;
      this.attemptControl = undefined;
      this.busy.set(undefined);
    }
  }

  private focusFailedField(
    control: HTMLElement,
    field: HTMLInputElement,
  ): void {
    // Avoid moving focus back into the form after the user deliberately left it.
    if (control.matches(':focus')) field.focus();
  }
}

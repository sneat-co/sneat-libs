import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  input,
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
} from './sign-in-contract';
import {
  authErrorCode,
  resetConfirmation,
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

const submitLabels: Record<EmailMode, string> = {
  login: 'Sign in',
  signup: 'Create account',
  reset: 'Send password reset link',
};

const progressLabels: Record<SignInOperation, string> = {
  provider: 'Signing in…',
  login: 'Signing in…',
  signup: 'Creating account…',
  reset: 'Sending reset link…',
};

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
  readonly providersLabel = input('Sign-in providers');
  readonly separatorLabel = input('or');

  protected readonly mode = signal<EmailMode>('login');
  protected readonly status = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal<SignInOperation | undefined>(undefined);
  protected readonly managedEmailInert = computed(
    () => this.disabled() || this.busy() === 'provider',
  );
  protected readonly emailInvalid = signal(false);
  protected readonly passwordInvalid = signal(false);
  protected readonly submitLabel = computed(() => submitLabels[this.mode()]);
  protected readonly emailAction = computed(() => {
    const actions = this.actions();
    switch (this.mode()) {
      case 'login':
        return actions?.signInWithEmail;
      case 'signup':
        return actions?.signUpWithEmail;
      case 'reset':
        return actions?.resetPassword;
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
            : `Sign in with ${name}`,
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

  protected clearFeedback(): void {
    this.status.set('');
    this.error.set('');
    this.emailInvalid.set(false);
    this.passwordInvalid.set(false);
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
      this.emailInvalid.set(true);
      this.error.set('Enter a valid email address.');
      email.focus();
      return;
    }
    const address = email.value.trim();
    const actions = this.actions();
    const mode = this.mode();
    if (mode === 'reset') {
      const reset = actions?.resetPassword;
      if (reset)
        void this.run(mode, (signal) => reset(address, signal), control);
      return;
    }
    if (!password) return;
    if (!password.value || (mode === 'signup' && password.value.length < 6)) {
      this.passwordInvalid.set(true);
      this.error.set(
        mode === 'signup'
          ? 'Use at least 6 characters.'
          : 'Enter your password.',
      );
      password.focus();
      return;
    }
    const action =
      mode === 'signup' ? actions?.signUpWithEmail : actions?.signInWithEmail;
    if (!action) return;
    void this.run(
      mode,
      (signal) => action(address, password.value, signal),
      control,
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
  ): Promise<void> {
    if (this.attempt || this.disabled()) return;
    this.clearFeedback();
    const attempt = new AbortController();
    this.attempt = attempt;
    this.attemptControl = control;
    this.busy.set(operation);
    this.status.set(
      operation === 'provider'
        ? (this.busyLabel() ?? progressLabels.provider)
        : progressLabels[operation],
    );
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
      this.status.set(operation === 'reset' ? resetConfirmation : '');
      if (operation !== 'reset') {
        this.credentials()?.nativeElement.reset();
        this.mode.set('login');
      }
    } catch (error) {
      this.status.set('');
      if (attempt.signal.aborted) {
        this.status.set(
          error instanceof DOMException && error.name === 'TimeoutError'
            ? 'The request took too long. Try again.'
            : 'Stopped waiting. You can try again.',
        );
      } else {
        const code = authErrorCode(error);
        if (operation === 'reset' && code === 'auth/user-not-found') {
          this.status.set(resetConfirmation);
        } else {
          this.error.set(safeAuthMessage(code, operation));
        }
      }
    } finally {
      clearTimeout(timeout);
      this.attempt = undefined;
      this.attemptControl = undefined;
      this.busy.set(undefined);
    }
  }
}

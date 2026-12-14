import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { SneatAuthStateService } from '@sneat/auth-core';
import { defer } from 'rxjs';
import { safeAuthReturnPath } from '../login-page/safe-auth-return-path';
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
  protected readonly defaultLabels = AUTH_UI_LABELS_EN;
  private readonly route = inject(ActivatedRoute);
  private readonly authStateService = inject(SneatAuthStateService);
  private readonly navController = inject(NavController);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly email = signal('');
  protected readonly emailFromStorage = signal(false);
  protected readonly signInFailed = signal(false);
  protected readonly phase = signal<
    'confirm-email' | 'signing' | 'navigating' | 'navigation-failed'
  >('confirm-email');
  protected readonly validEmail = computed(() =>
    /^[^\s@]+@[^\s@]+$/.test(this.email().trim()),
  );
  private readonly returnTo = safeAuthReturnPath(
    this.route.snapshot.queryParamMap.get('returnTo'),
  );
  protected readonly loginQueryParams = this.returnTo
    ? { returnTo: this.returnTo }
    : undefined;

  constructor() {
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
        next: () => void this.continueToDestination(),
        error: () => {
          this.phase.set('confirm-email');
          this.emailFromStorage.set(false);
          this.signInFailed.set(true);
        },
      });
  }

  protected async continueToDestination(): Promise<void> {
    this.phase.set('navigating');
    try {
      if (await this.navController.navigateRoot(this.returnTo ?? '/')) return;
    } catch {
      // Show a navigation retry; the email link was already used successfully.
    }
    this.phase.set('navigation-failed');
  }
}

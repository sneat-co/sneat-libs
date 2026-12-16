import { LocationStrategy } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonSpinner,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { firstValueFrom } from 'rxjs';
import { AUTH_LOGIN_PATH } from '@sneat/auth-core';
import { SsoApiService } from './sso-api.service';
import { ssoErrorMessage } from './sso-errors';
import { AUTH_UI_LABELS } from '../i18n/auth-ui-labels';

import {
  applicationBaseURL,
  emailDomain,
  ssoBrowserBindingStorageKey,
  ssoLoginReturnToStorageKey,
} from './sso.models';
import { safeAuthReturnPath } from '../pages/login-page/safe-auth-return-path';

@Component({
  selector: 'sneat-sso-login-page',
  templateUrl: './sso-login-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    IonBackButton,
    IonButton,
    IonButtons,
    IonCard,
    IonCardContent,
    IonContent,
    IonHeader,
    IonInput,
    IonItem,
    IonLabel,
    IonSpinner,
    IonText,
    IonTitle,
    IonToolbar,
  ],
})
export class SsoLoginPageComponent implements OnInit {
  protected readonly L = inject(AUTH_UI_LABELS);
  protected readonly loginPath = inject(AUTH_LOGIN_PATH);
  private readonly route = inject(ActivatedRoute);
  private readonly locationStrategy = inject(LocationStrategy);
  private readonly sso = inject(SsoApiService);

  protected readonly workEmail = signal('');
  protected readonly fixedDomain = signal<string | undefined>(undefined);
  protected readonly unknownDomain = signal<string | undefined>(undefined);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly returnTo = safeAuthReturnPath(
    this.route.snapshot.queryParamMap.get('returnTo'),
  );
  protected readonly validEmail = computed(() => {
    const domain = emailDomain(this.workEmail());
    return !!domain && (!this.fixedDomain() || domain === this.fixedDomain());
  });
  private readonly regularLoginContinuation = computed(() => {
    if (this.returnTo) {
      // The inline caller already has an explicit continuation; send regular
      // sign-in back there rather than diverting checkout into SSO setup.
      return this.returnTo;
    }
    const domain = this.unknownDomain();
    const query = new URLSearchParams();
    if (domain) query.set('domain', domain);
    return `/sso/setup${query.size ? `?${query.toString()}` : ''}`;
  });

  ngOnInit(): void {
    // An unknown host is intentionally ignored; ordinary app hosts still use
    // email-domain discovery. A claimed tenant host returns its fixed domain.
    firstValueFrom(this.sso.discover(''))
      .then((result) => {
        if (result.configured && result.fixedDomain) {
          this.fixedDomain.set(result.domain);
        }
      })
      .catch(() => undefined);
  }

  protected continueWithRegularLogin(): void {
    // `/login` is a separate application entry point in consuming Sneat apps.
    // Force a document navigation so Ionic does not treat it as an in-app
    // route and leave an empty router outlet.
    const login = new URL(this.loginPath, location.origin);
    try {
      const target = new URL(
        this.locationStrategy.prepareExternalUrl(this.loginPath),
        login.origin,
      );
      if (
        target.origin === login.origin &&
        target.protocol === login.protocol &&
        !target.username &&
        !target.password &&
        !target.search &&
        !target.hash
      ) {
        login.pathname = target.pathname;
      }
    } catch {
      // Retain the origin-root document entry if the navigation base is invalid.
    }
    login.hash = this.regularLoginContinuation();
    location.assign(login.href);
  }

  protected async continue(): Promise<void> {
    if (!this.validEmail() || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(undefined);
    this.unknownDomain.set(undefined);
    try {
      const discovery = await firstValueFrom(
        this.sso.discover(this.workEmail()),
      );
      if (!discovery.configured) {
        this.unknownDomain.set(discovery.domain);
        return;
      }
      const start = await firstValueFrom(
        this.sso.startLogin(this.workEmail(), applicationBaseURL()),
      );
      if (!start.browserBinding) {
        throw new Error('The SSO service did not bind this sign-in attempt.');
      }
      sessionStorage.setItem(ssoBrowserBindingStorageKey, start.browserBinding);
      sessionStorage.removeItem(ssoLoginReturnToStorageKey);
      if (this.returnTo) {
        sessionStorage.setItem(ssoLoginReturnToStorageKey, this.returnTo);
      }
      location.assign(start.authorizationURL);
    } catch (error) {
      this.error.set(ssoErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}

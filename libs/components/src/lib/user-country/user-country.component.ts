import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
} from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonIcon,
  IonInput,
  IonItemDivider,
  IonLabel,
} from '@ionic/angular';
import { SneatApiService } from '@sneat/api';
import { SneatUserService } from '@sneat/auth-core';
import { ClassName, SneatBaseComponent } from '@sneat/ui';
import { Subscription, take, takeUntil } from 'rxjs';
import { CountryInputComponent } from '../country-input';
import { ICountry, CountriesLoaderService } from '../country-selector';

interface CurrencyPreference {
  readonly userID: string;
  readonly revision: string;
  readonly countryID?: string;
  readonly primaryCurrency?: string;
  readonly suggestedCurrency?: string;
}

const currencyCode = /^[A-Z]{3}$/;
const countryCode = /^[A-Z]{2}$/;
const countryNames = new Intl.DisplayNames(undefined, { type: 'region' });
let ipCountryCached: string | undefined;

@Component({
  imports: [
    CountryInputComponent,
    IonButton,
    IonCard,
    IonCardContent,
    IonIcon,
    IonInput,
    IonItemDivider,
    IonLabel,
  ],
  providers: [{ provide: ClassName, useValue: 'UserCountryComponent' }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'sneat-user-country',
  templateUrl: './user-country.component.html',
  styles: [
    `
      ion-item-divider h2 {
        font-size: 1rem;
        margin-block: 0.5rem;
      }

      ion-button {
        max-width: 100%;
        white-space: normal;
      }
    `,
  ],
})
export class UserCountryComponent extends SneatBaseComponent {
  private readonly httpClient = inject(HttpClient);
  private readonly api = inject(SneatApiService);
  private readonly userService = inject(SneatUserService);
  private readonly countriesLoader = inject(CountriesLoaderService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly stepHeading =
    viewChild<ElementRef<HTMLElement>>('stepHeading');
  private readonly currencyInput = viewChild(IonInput);
  private readonly resultMessage =
    viewChild<ElementRef<HTMLElement>>('resultMessage');

  public readonly doNotHide = input(false);

  protected readonly $ipCountry = signal<ICountry | undefined>(undefined);
  protected readonly $detectingCountry = signal(false);
  protected readonly $choosingCountry = signal(false);
  protected readonly $userCountryID = signal('');
  protected readonly $userHasCountry = computed(() => {
    const countryID = this.$userCountryID();
    return !!countryID && countryID !== '--';
  });
  protected readonly $savingCountry = signal(false);
  protected readonly $awaitingRecord = signal(true);
  protected readonly $pickerVersion = signal(0);
  protected readonly $attemptedCountryID = signal('');
  protected readonly $attemptedCountryName = computed(() => {
    const countryID = this.$attemptedCountryID();
    return countryID ? countryNames.of(countryID) : undefined;
  });
  protected readonly $countryError = signal('');

  protected readonly $confirmedCountry = signal('');
  protected readonly $confirmedCountryName = computed(() => {
    const countryID = this.$confirmedCountry();
    return countryCode.test(countryID) ? countryNames.of(countryID) : undefined;
  });
  protected readonly $correctingCountry = computed(
    () => !!this.$confirmedCountry() && this.$choosingCountry(),
  );
  protected readonly $currencyReview = signal<CurrencyPreference | undefined>(
    undefined,
  );
  protected readonly $loadingCurrency = signal(false);
  protected readonly $savingCurrency = signal(false);
  protected readonly $currencyError = signal('');
  protected readonly $editingCurrency = signal(false);
  protected readonly $currencyChoice = signal('');
  protected readonly $currencyChoiceValid = computed(() =>
    currencyCode.test(this.$currencyChoice()),
  );
  protected readonly $result = signal('');

  private userID?: string;
  private observedCountryID = '';
  private userRequests = new Subscription();
  private currencyLookup?: Subscription;
  private currencySave?: Subscription;
  private focusTimer?: ReturnType<typeof setTimeout>;
  private countryDetectionStarted = false;

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.focusTimer));
    this.subs.add(this.userRequests);
    this.userService.userState
      .pipe(takeUntil(this.destroyed$))
      .subscribe((user) => {
        const userID =
          user.status === 'authenticated' ? user.user?.uid : undefined;
        if (userID !== this.userID) {
          clearTimeout(this.focusTimer);
          this.userID = userID;
          this.userRequests.unsubscribe();
          this.userRequests = new Subscription();
          this.subs.add(this.userRequests);
          this.endCountrySave();
          this.$attemptedCountryID.set('');
          this.$countryError.set('');
          this.$choosingCountry.set(false);
          this.observedCountryID = '';
          this.$userCountryID.set('');
          this.clearCurrencyStep();
          this.$result.set('');
        }
        this.$awaitingRecord.set(!userID || !user.record);
        this.trackCountry(
          userID && user.record ? user.record.countryID || '--' : '',
        );
      });
    effect(() => {
      if (this.$userCountryID() === '--' && !this.countryDetectionStarted) {
        this.getIpCountry();
      }
    });
  }

  private trackCountry(countryID: string): void {
    // Ignore repeats of the pre-save snapshot while the country write catches up.
    if (countryID === this.observedCountryID) {
      return;
    }
    this.observedCountryID = countryID;
    this.$userCountryID.set(countryID);
    if (this.$confirmedCountry() && countryID !== this.$confirmedCountry()) {
      this.invalidateCurrencyReview(countryID);
    } else if (!countryCode.test(countryID) && this.$result()) {
      this.returnToCountryConfirmation();
    }
  }

  private invalidateCurrencyReview(countryID: string): void {
    if (!countryCode.test(countryID)) {
      this.returnToCountryConfirmation();
      return;
    }
    this.currencyLookup?.unsubscribe();
    this.$loadingCurrency.set(false);
    this.$confirmedCountry.set(countryID);
    this.$currencyReview.set(undefined);
    this.$currencyError.set(
      'Your country changed. Review your preferred currency again.',
    );
    const card = this.stepHeading()?.nativeElement.closest('ion-card');
    if (card?.contains(card.ownerDocument.activeElement)) {
      this.focusHeading();
    }
  }

  private returnToCountryConfirmation(): void {
    this.clearCurrencyStep();
    this.$result.set('');
    this.$userCountryID.set('--');
    this.$choosingCountry.set(true);
    this.focusHeading();
  }

  private getIpCountry(): void {
    this.countryDetectionStarted = true;
    this.$detectingCountry.set(true);
    if (ipCountryCached) {
      this.loadDetectedCountry(ipCountryCached);
      return;
    }
    this.httpClient
      .get('https://ipapi.co/country', {
        headers: new HttpHeaders({ Accept: 'text/plain' }),
        responseType: 'text',
      })
      .pipe(takeUntil(this.destroyed$))
      .subscribe({
        next: (countryID) => {
          ipCountryCached = countryID;
          this.loadDetectedCountry(countryID);
        },
        error: (error) => {
          this.$detectingCountry.set(false);
          this.errorLogger.logError(error, 'Failed to detect country', {
            show: false,
          });
        },
      });
  }

  private loadDetectedCountry(countryID: string): void {
    void this.countriesLoader
      .getCountryByID(countryID)
      .then((country) => this.$ipCountry.set(country))
      .catch((error) =>
        this.errorLogger.logError(error, 'Failed to load detected country', {
          show: false,
        }),
      )
      .finally(() => this.$detectingCountry.set(false));
  }

  protected chooseCountry(): void {
    this.$choosingCountry.set(true);
    this.focusCountryControl('picker');
  }

  protected backToQuestion(): void {
    this.$choosingCountry.set(false);
    this.$attemptedCountryID.set('');
    this.$countryError.set('');
    this.focusCountryControl('button');
  }

  protected onCountryOfResidenceChanged(countryID: string): void {
    if (this.$savingCountry() || this.$awaitingRecord()) return;
    if (countryID === this.$userCountryID()) {
      this.$attemptedCountryID.set('');
      this.$countryError.set('');
      return;
    }
    this.$choosingCountry.set(true);
    const active = this.host.nativeElement.ownerDocument.activeElement;
    const refocusPicker =
      !!active &&
      (this.host.nativeElement.contains(active) ||
        !!active.closest('.select-popover'));
    this.setCountry(countryID, refocusPicker);
  }

  protected cancelCountryCorrection(): void {
    this.$attemptedCountryID.set('');
    this.$countryError.set('');
    this.$choosingCountry.set(false);
    this.focusHeading();
  }

  protected setCountry(countryID?: string, refocusPicker = false): void {
    const userID = this.userID;
    if (
      !userID ||
      userID !== this.userService.currentUserID ||
      !countryID ||
      !countryCode.test(countryID) ||
      this.$awaitingRecord() ||
      countryID === this.$userCountryID() ||
      this.$savingCountry()
    ) {
      return;
    }
    const offerCurrency =
      !this.doNotHide() &&
      (!this.$userHasCountry() || this.$correctingCountry());
    this.$attemptedCountryID.set(countryID);
    this.$savingCountry.set(true);
    this.$countryError.set('');
    this.userRequests.add(
      this.userService
        .setUserCountry(countryID)
        .pipe(take(1))
        .subscribe({
          next: () => {
            this.endCountrySave();
            this.$attemptedCountryID.set('');
            this.$choosingCountry.set(false);
            this.$userCountryID.set(countryID);
            if (offerCurrency) {
              this.clearCurrencyStep();
              this.$confirmedCountry.set(countryID);
              this.reviewCurrency();
            } else if (refocusPicker) {
              this.focusCountryControl('picker');
            }
          },
          error: (error) => {
            this.endCountrySave();
            this.$countryError.set(
              'Couldn’t save your country. Please try again.',
            );
            this.errorLogger.logError(error, 'Failed to save user country', {
              show: false,
            });
            if (refocusPicker) this.focusCountryControl('picker');
            else this.focusHeading();
          },
        }),
    );
  }

  private endCountrySave(): void {
    this.$savingCountry.set(false);
    this.$pickerVersion.update((version) => version + 1);
  }

  protected reviewCurrency(): void {
    const userID = this.userID;
    const countryID = this.$confirmedCountry();
    if (
      !userID ||
      userID !== this.userService.currentUserID ||
      !countryCode.test(countryID) ||
      this.$awaitingRecord() ||
      this.$loadingCurrency() ||
      this.$savingCurrency()
    ) {
      return;
    }
    this.$currencyError.set('');
    this.$loadingCurrency.set(true);
    this.focusHeading();
    this.currencyLookup = this.api
      .get<CurrencyPreference>('users/primary_currency')
      .pipe(take(1))
      .subscribe({
        next: (preference) => {
          this.$loadingCurrency.set(false);
          if (
            preference?.userID !== userID ||
            typeof preference.revision !== 'string' ||
            !/^(?:0|[1-9]\d*)$/.test(preference.revision)
          ) {
            this.$currencyError.set(
              'Your profile changed. Review your preferred currency again.',
            );
            return;
          }
          const reviewedCountry = preference.countryID || '';
          if (reviewedCountry !== countryID) {
            this.invalidateCurrencyReview(reviewedCountry);
            return;
          }
          if (preference.primaryCurrency) {
            this.finishCurrency(
              `Your preferred currency is ${preference.primaryCurrency}.`,
            );
            return;
          }
          this.$currencyReview.set(preference);
          this.$editingCurrency.set(
            this.$editingCurrency() ||
              !currencyCode.test(preference.suggestedCurrency ?? ''),
          );
        },
        error: (error) => {
          this.$loadingCurrency.set(false);
          this.$currencyError.set(
            'Couldn’t load your preferred currency. Try again or skip this step.',
          );
          this.errorLogger.logError(
            error,
            'Failed to load currency preference',
            { show: false },
          );
        },
      });
    this.userRequests.add(this.currencyLookup);
  }

  protected chooseCurrency(): void {
    this.$editingCurrency.set(true);
    const review = this.$currencyReview();
    this.focusAfterRender(() => {
      void this.currencyInput()
        ?.getInputElement()
        .then((input) => {
          if (this.$currencyReview() === review && this.canMoveFocus())
            input?.focus();
        });
    });
  }

  protected updateCurrencyChoice(value?: string | null): void {
    this.$currencyChoice.set((value ?? '').trim().toUpperCase());
    this.$currencyError.set('');
  }

  protected saveCurrency(currency?: string): void {
    const review = this.$currencyReview();
    if (
      !review ||
      review.userID !== this.userID ||
      review.userID !== this.userService.currentUserID ||
      !review.countryID ||
      !countryCode.test(review.countryID) ||
      review.countryID !== this.$confirmedCountry() ||
      this.$awaitingRecord() ||
      this.$choosingCountry() ||
      !currency ||
      !currencyCode.test(currency) ||
      this.$savingCurrency()
    ) {
      return;
    }
    this.$savingCurrency.set(true);
    this.$currencyError.set('');
    this.focusHeading();
    this.currencySave = this.api
      .post<void>('users/set_primary_currency', {
        userID: review.userID,
        expectedRevision: review.revision,
        currency,
      })
      .pipe(take(1))
      .subscribe({
        next: () =>
          this.finishCurrency(`${currency} saved as your preferred currency.`),
        error: (error) => {
          this.$savingCurrency.set(false);
          if (
            this.$currencyReview() === review &&
            error instanceof HttpErrorResponse &&
            error.status === 400
          ) {
            this.$currencyError.set(
              'Choose a supported currency code or skip this step.',
            );
            this.chooseCurrency();
          } else {
            this.$currencyReview.set(undefined);
            this.$currencyError.set(
              'Couldn’t save your preferred currency. Review it again or skip this step.',
            );
          }
          this.errorLogger.logError(
            error,
            'Failed to save currency preference',
            { show: false },
          );
        },
      });
    this.userRequests.add(this.currencySave);
  }

  protected skipCurrency(): void {
    if (this.$confirmedCountry() && !this.$savingCurrency()) {
      this.finishCurrency('Country saved.');
    }
  }

  private finishCurrency(message: string): void {
    this.clearCurrencyStep();
    this.$result.set(message);
    this.focusAfterRender(() => this.resultMessage()?.nativeElement.focus());
  }

  private clearCurrencyStep(): void {
    this.currencyLookup?.unsubscribe();
    this.currencySave?.unsubscribe();
    this.$confirmedCountry.set('');
    this.$currencyReview.set(undefined);
    this.$loadingCurrency.set(false);
    this.$savingCurrency.set(false);
    this.$currencyError.set('');
    this.$editingCurrency.set(false);
    this.$currencyChoice.set('');
  }

  private focusCountryControl(target: 'picker' | 'button'): void {
    clearTimeout(this.focusTimer);
    const accountRequests = this.userRequests;
    const host = this.host.nativeElement;
    const active = host.ownerDocument.activeElement;
    const focus = () => {
      if (accountRequests !== this.userRequests) return;
      const current = host.ownerDocument.activeElement;
      if (current?.closest('.select-popover')) {
        this.focusTimer = setTimeout(focus, 100);
        return;
      }
      if (
        !this.canMoveFocus() ||
        (current !== active && current !== host.ownerDocument.body)
      )
        return;
      if (target === 'button') {
        const button = host.querySelector<HTMLElement>('.sneat-choose-country');
        (button?.shadowRoot?.querySelector('button') ?? button)?.focus();
        return;
      }
      const input = host.querySelector('sneat-country-input');
      const select = input?.querySelector('ion-select');
      if (select) {
        (select.shadowRoot?.querySelector('button') ?? select).focus();
        return;
      }
      void input?.querySelector('ion-input')?.setFocus();
    };
    this.focusTimer = setTimeout(focus, 100);
  }

  private focusHeading(): void {
    this.focusAfterRender(() => this.stepHeading()?.nativeElement.focus());
  }

  private canMoveFocus(): boolean {
    const host = this.host.nativeElement;
    const document = host.ownerDocument;
    const active = document.activeElement;
    return !active || active === document.body || host.contains(active);
  }

  private focusAfterRender(focus: () => void): void {
    const accountRequests = this.userRequests;
    afterNextRender(
      {
        write: () => {
          if (this.userRequests === accountRequests && this.canMoveFocus())
            focus();
        },
      },
      { injector: this.injector },
    );
  }
}

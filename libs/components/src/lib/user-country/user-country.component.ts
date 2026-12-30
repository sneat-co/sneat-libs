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
let ipCountryCached: string | undefined;

@Component({
  imports: [
    CountryInputComponent,
    IonButton,
    IonCard,
    IonCardContent,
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
  protected readonly $countryError = signal('');

  protected readonly $confirmedCountry = signal('');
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
  private userRequests = new Subscription();
  private currencyLookup?: Subscription;
  private countryDetectionStarted = false;

  constructor() {
    super();
    this.subs.add(this.userRequests);
    this.userService.userState
      .pipe(takeUntil(this.destroyed$))
      .subscribe((user) => {
        const userID =
          user.status === 'authenticated' ? user.user?.uid : undefined;
        if (userID !== this.userID) {
          this.userID = userID;
          this.userRequests.unsubscribe();
          this.userRequests = new Subscription();
          this.subs.add(this.userRequests);
          this.$savingCountry.set(false);
          this.$countryError.set('');
          this.$choosingCountry.set(false);
          this.clearCurrencyStep();
          this.$result.set('');
        }
        this.$userCountryID.set(
          userID && user.record ? user.record.countryID || '--' : '',
        );
      });
    effect(() => {
      if (this.$userCountryID() === '--' && !this.countryDetectionStarted) {
        this.getIpCountry();
      }
    });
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
    this.countriesLoader.getCountryByID(countryID).then((country) => {
      this.$ipCountry.set(country);
      this.$detectingCountry.set(false);
    });
  }

  protected chooseCountry(): void {
    this.$choosingCountry.set(true);
    this.focusAfterRender(() => this.stepHeading()?.nativeElement.focus());
  }

  protected setCountry(countryID?: string): void {
    const userID = this.userID;
    if (
      !userID ||
      userID !== this.userService.currentUserID ||
      !countryID ||
      countryID === '--' ||
      countryID === this.$userCountryID() ||
      this.$savingCountry()
    ) {
      return;
    }
    const offerCurrency = !this.doNotHide() && !this.$userHasCountry();
    this.$savingCountry.set(true);
    this.$countryError.set('');
    this.userRequests.add(
      this.userService
        .setUserCountry(countryID)
        .pipe(take(1))
        .subscribe({
          next: () => {
            this.$savingCountry.set(false);
            this.$userCountryID.set(countryID);
            if (offerCurrency) {
              this.$confirmedCountry.set(countryID);
              this.reviewCurrency();
            }
            this.focusAfterRender(() =>
              this.stepHeading()?.nativeElement.focus(),
            );
          },
          error: (error) => {
            this.$savingCountry.set(false);
            this.$countryError.set(
              'Couldn’t save your country. Please try again.',
            );
            this.errorLogger.logError(error, 'Failed to save user country', {
              show: false,
            });
            this.focusAfterRender(() =>
              this.stepHeading()?.nativeElement.focus(),
            );
          },
        }),
    );
  }

  protected reviewCurrency(): void {
    const userID = this.userID;
    const countryID = this.$confirmedCountry();
    if (
      !userID ||
      userID !== this.userService.currentUserID ||
      !countryID ||
      this.$loadingCurrency()
    ) {
      return;
    }
    this.$currencyError.set('');
    this.$loadingCurrency.set(true);
    this.currencyLookup = this.api
      .get<CurrencyPreference>('users/primary_currency')
      .pipe(take(1))
      .subscribe({
        next: (preference) => {
          this.$loadingCurrency.set(false);
          if (
            preference?.userID !== userID ||
            preference.countryID !== countryID ||
            typeof preference.revision !== 'string' ||
            !/^(?:0|[1-9]\d*)$/.test(preference.revision)
          ) {
            this.$currencyError.set(
              'Your profile changed. Review your preferred currency again.',
            );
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
    this.focusAfterRender(() => {
      void this.currencyInput()
        ?.getInputElement()
        .then((input) => input?.focus());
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
      !currency ||
      !currencyCode.test(currency) ||
      this.$savingCurrency()
    ) {
      return;
    }
    this.$savingCurrency.set(true);
    this.$currencyError.set('');
    this.userRequests.add(
      this.api
        .post<void>('users/set_primary_currency', {
          userID: review.userID,
          expectedRevision: review.revision,
          currency,
        })
        .pipe(take(1))
        .subscribe({
          next: () =>
            this.finishCurrency(
              `${currency} saved as your preferred currency.`,
            ),
          error: (error) => {
            this.$savingCurrency.set(false);
            if (error instanceof HttpErrorResponse && error.status === 400) {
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
        }),
    );
  }

  protected skipCurrency(): void {
    if (!this.$savingCurrency()) {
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
    this.$confirmedCountry.set('');
    this.$currencyReview.set(undefined);
    this.$loadingCurrency.set(false);
    this.$savingCurrency.set(false);
    this.$currencyError.set('');
    this.$editingCurrency.set(false);
    this.$currencyChoice.set('');
  }

  private focusAfterRender(focus: () => void): void {
    const userID = this.userID;
    afterNextRender(
      {
        write: () => {
          if (this.userID === userID) focus();
        },
      },
      { injector: this.injector },
    );
  }
}

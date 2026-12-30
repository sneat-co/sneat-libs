import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  OnDestroy,
  signal,
  inject,
  input
} from '@angular/core';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonIcon,
  IonLabel,
} from '@ionic/angular';
import { SneatUserService } from '@sneat/auth-core';
import { ClassName, SneatBaseComponent } from '@sneat/ui';
import { map, race, takeUntil } from 'rxjs';
import { CountryInputComponent } from '../country-input';
import { ICountry, CountriesLoaderService } from '../country-selector';

let ipCountryCached: string | undefined; // TODO: Should have expiration?

@Component({
  imports: [
    CountryInputComponent,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonButton,
    IonIcon,
    IonLabel,
    IonCard,
  ],
  providers: [
    {
      provide: ClassName,
      useValue: 'UserCountryComponent',
    },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'sneat-user-country',
  templateUrl: './user-country.component.html',
})
export class UserCountryComponent
  extends SneatBaseComponent
  implements OnDestroy
{
  private readonly httpClient = inject(HttpClient);
  private readonly userService = inject(SneatUserService);
  private readonly countriesLoader = inject(CountriesLoaderService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly $ipCountryID = signal('');
  protected readonly $ipCountry = signal<ICountry | undefined>(undefined);

  protected readonly $userCountryID = signal<string>('');
  protected readonly $userHasCountry = computed(() => {
    const userCountryID = this.$userCountryID();
    return !!userCountryID && userCountryID !== '--';
  });

  protected isCountryDetectionStarted = false;
  protected readonly $detectingCountry = signal(false);
  protected readonly $saving = signal(false);
  /** The person said the detected country is wrong: show the full list. */
  protected readonly $choosingCountry = signal(false);
  /** Bumped when a save ends, to redraw the picker with the saved country. */
  protected readonly $pickerVersion = signal(0);

  public readonly doNotHide = input(false);

  private trackUserRecord(): void {
    this.userService.userState
      .pipe(takeUntil(this.destroyed$))
      .subscribe((user) => {
        if (user.record) {
          this.$userCountryID.set(user?.record?.countryID || '--');
        }
      });
  }

  constructor() {
    super();
    this.trackUserRecord();
    // this.getIpCountry();
    effect(() => {
      const userCountryID = this.$userCountryID();
      if (
        userCountryID === '--' &&
        // It looks like using signal here can cause an infinite loop
        !this.isCountryDetectionStarted
      ) {
        this.getIpCountry();
      }
    });
  }

  protected onCountryOfResidenceChanged(countryID: string): void {
    if (countryID) {
      // Keeps the picker open if the save fails.
      this.$choosingCountry.set(true);
    }
    this.setCountry(countryID);
  }

  protected chooseCountry(): void {
    this.$choosingCountry.set(true);
    this.afterIonicRender(() => {
      const search =
        this.host.nativeElement.querySelector<HTMLIonInputElement>('ion-input');
      void search?.setFocus();
    });
  }

  protected backToQuestion(): void {
    this.$choosingCountry.set(false);
    this.afterIonicRender(() => {
      const button = this.host.nativeElement.querySelector(
        '.sneat-choose-country',
      );
      // An Ionic button's focusable control is inside its shadow root.
      button?.shadowRoot?.querySelector('button')?.focus();
    });
  }

  /** Ionic elements cannot take focus until they have rendered. */
  private afterIonicRender(callback: () => void): void {
    setTimeout(callback, 100);
  }

  private getIpCountry(): void {
    if (this.isCountryDetectionStarted) {
      return;
    }
    this.isCountryDetectionStarted = true;
    if (ipCountryCached) {
      this.$ipCountryID.set(ipCountryCached);
      this.countriesLoader.getCountryByID(ipCountryCached).then((country) => {
        this.$ipCountry.set(country);
      });
      return;
    }
    this.$detectingCountry.set(true);
    // console.log('UserCountryComponent: Detecting IP country...');
    race(
      this.httpClient
        .get<string>('https://ipapi.co/country', {
          headers: new HttpHeaders({
            Accept: 'text/plain',
          }),
          responseType: 'text' as 'json',
        })
        .pipe(
          map((country) => ({ source: 'https://ipapi.co/country', country })),
        ),
    ).subscribe({
      next: (response) => {
        // console.log('UserCountryComponent: Got IP country:', response);
        const ipCountryID = response.country;
        ipCountryCached = ipCountryID;
        this.$ipCountryID.set(ipCountryID);
        this.countriesLoader.getCountryByID(ipCountryID).then((country) => {
          this.$ipCountry.set(country);
        });
        this.$detectingCountry.set(false);
      },
      error: (err) => {
        this.$detectingCountry.set(false);
        // console.error('UserCountryComponent: Failed to get IP country', err);
        this.errorLogger.logError(
          err,
          'UserCountryComponent: Failed to get IP country',
          {
            show: false,
          },
        );
      },
    });
  }

  protected setCountry(countryID?: string): void {
    if (!countryID || this.$saving()) {
      return;
    }
    this.$saving.set(true);
    this.userService.setUserCountry(countryID).subscribe({
      next: () => {
        // console.log('UserCountryComponent: User country set to', countryID);
        this.$userCountryID.set(countryID);
        this.$choosingCountry.set(false);
        this.onSaveEnded();
      },
      error: (err) => {
        this.errorLogger.logError(
          err,
          'UserCountryComponent: Failed to set user country',
        );
        this.onSaveEnded();
      },
    });
  }

  private onSaveEnded(): void {
    this.$saving.set(false);
    this.$pickerVersion.update((version) => version + 1);
  }
}

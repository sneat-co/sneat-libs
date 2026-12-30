import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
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

  /** The signed-in person, and how many times another one has replaced them. */
  private uid?: string;
  private accountChanges = 0;
  /** Another person signed in and their record has not arrived yet. */
  protected readonly $awaitingRecord = signal(false);
  private isDestroyed = false;
  private focusTimer?: ReturnType<typeof setTimeout>;

  private trackUserRecord(): void {
    this.userService.userState
      .pipe(takeUntil(this.destroyed$))
      .subscribe((user) => {
        const uid = user.user?.uid;
        if (uid) {
          if (this.uid && uid !== this.uid) {
            this.accountChanges++;
            this.$choosingCountry.set(false);
            this.$userCountryID.set('');
            this.$awaitingRecord.set(true);
            this.onSaveEnded();
          }
          this.uid = uid;
        }
        if (user.record) {
          this.$userCountryID.set(user?.record?.countryID || '--');
          this.$awaitingRecord.set(false);
        }
      });
  }

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => {
      this.isDestroyed = true;
      clearTimeout(this.focusTimer);
    });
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
    const focused = document.activeElement;
    // The dropdown's popover is rendered outside the card.
    const hadFocus =
      !!this.pickerElement()?.contains(focused) ||
      !!focused?.closest('.select-popover');
    this.setCountry(countryID, hadFocus);
  }

  protected chooseCountry(): void {
    this.$choosingCountry.set(true);
    this.focusPicker();
  }

  protected backToQuestion(): void {
    this.$choosingCountry.set(false);
    this.focusLater(() => {
      const button = this.host.nativeElement.querySelector(
        '.sneat-choose-country',
      );
      // An Ionic button's focusable control is inside its shadow root.
      button?.shadowRoot?.querySelector('button')?.focus();
    });
  }

  private pickerElement(): Element | null {
    return this.host.nativeElement.querySelector('ion-card-content');
  }

  /** Focuses the picker's control: the dropdown, or else the search field. */
  private focusPicker(): void {
    this.focusLater(() => {
      const dropdown = this.pickerElement()?.querySelector('ion-select');
      if (dropdown) {
        (dropdown.shadowRoot?.querySelector('button') ?? dropdown).focus();
        return;
      }
      void this.pickerElement()?.querySelector('ion-input')?.setFocus();
    });
  }

  /**
   * Ionic elements cannot take focus until they have rendered. Focus is moved
   * only if the person has not put it somewhere else in the meantime.
   */
  private focusLater(focus: () => void): void {
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      const focused = document.activeElement;
      if (focused?.closest('.select-popover')) {
        this.focusLater(focus); // the popover is still closing
      } else if (!focused || focused === document.body) {
        focus();
      }
    }, 100);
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

  protected setCountry(countryID?: string, refocusPicker = false): void {
    if (!countryID || this.$saving() || this.$awaitingRecord()) {
      return;
    }
    this.$saving.set(true);
    const account = this.accountChanges;
    // The request is not cancelled, but a late answer must change nothing.
    const isStale = () => this.isDestroyed || account !== this.accountChanges;
    const end = () => {
      this.onSaveEnded();
      if (refocusPicker) {
        this.focusPicker();
      }
    };
    this.userService.setUserCountry(countryID).subscribe({
      next: () => {
        if (isStale()) {
          return;
        }
        // console.log('UserCountryComponent: User country set to', countryID);
        this.$userCountryID.set(countryID);
        this.$choosingCountry.set(false);
        end();
      },
      error: (err) => {
        if (isStale()) {
          return;
        }
        this.errorLogger.logError(
          err,
          'UserCountryComponent: Failed to set user country',
        );
        end();
      },
    });
  }

  private onSaveEnded(): void {
    this.$saving.set(false);
    this.$pickerVersion.update((version) => version + 1);
  }
}

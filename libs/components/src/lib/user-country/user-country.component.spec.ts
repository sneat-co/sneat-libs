import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideIonicAngular } from '@ionic/angular/provide';
import { SneatApiService } from '@sneat/api';
import { SneatUserService } from '@sneat/auth-core';
import { ErrorLogger } from '@sneat/core';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { CountryInputComponent } from '../country-input';
import { CountriesLoaderService } from '../country-selector';
import { UserCountryComponent } from './user-country.component';

describe('UserCountryComponent registration currency', () => {
  const userID = 'new-user';
  const revision = '9007199254740993';
  const suggestion = {
    userID,
    revision,
    countryID: 'US',
    suggestedCurrency: 'USD',
  };
  const unitedStates = {
    id: 'US',
    id3: 'USA',
    emoji: '🇺🇸',
    title: 'United States',
  };
  let fixture: ComponentFixture<UserCountryComponent>;
  let userState: BehaviorSubject<{
    status: 'authenticated' | 'notAuthenticated';
    user?: { uid: string };
    record?: { countryID?: string };
  }>;
  let api: { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
  let setUserCountry: ReturnType<typeof vi.fn>;
  let countrySave: Subject<void>;
  let screen: HTMLElement;

  beforeEach(async () => {
    userState = new BehaviorSubject<(typeof userState)['value']>({
      status: 'notAuthenticated',
    });
    countrySave = new Subject();
    setUserCountry = vi.fn(() => countrySave);
    api = {
      get: vi.fn(() => of(suggestion)),
      post: vi.fn(() => of(undefined)),
    };

    await TestBed.configureTestingModule({
      imports: [UserCountryComponent],
      providers: [
        provideIonicAngular(),
        { provide: ErrorLogger, useValue: { logError: vi.fn() } },
        { provide: HttpClient, useValue: { get: vi.fn(() => of('US')) } },
        { provide: SneatApiService, useValue: api },
        {
          provide: SneatUserService,
          useValue: {
            userState,
            get currentUserID() {
              return userState.value.user?.uid;
            },
            setUserCountry,
          },
        },
        {
          provide: CountriesLoaderService,
          useValue: {
            getCountryByID: vi.fn().mockResolvedValue(unitedStates),
            getCountries: vi.fn().mockResolvedValue([unitedStates]),
            loadFailed: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(UserCountryComponent);
    screen = fixture.nativeElement;
    fixture.detectChanges();
  });

  async function signIn(countryID?: string, uid = userID): Promise<void> {
    userState.next({
      status: 'authenticated',
      user: { uid },
      record: { countryID },
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function button(label: string): HTMLElement {
    const match = Array.from(screen.querySelectorAll('ion-button')).find(
      (element) => element.textContent?.trim() === label,
    );
    if (!match) throw new Error(`Missing button ${label}`);
    return match;
  }

  function click(label: string): void {
    button(label).click();
    fixture.detectChanges();
  }

  async function confirmCountry(): Promise<void> {
    await signIn();
    click('Yes, confirm country');
    countrySave.next(undefined);
    fixture.detectChanges();
  }

  it('only reads the authenticated currency after a successful country save and writes the reviewed revision only on acceptance', async () => {
    await signIn();
    expect(setUserCountry).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();

    click('Yes, confirm country');
    expect(setUserCountry).toHaveBeenCalledExactlyOnceWith('US');
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();

    countrySave.next(undefined);
    fixture.detectChanges();
    expect(api.get).toHaveBeenCalledExactlyOnceWith('users/primary_currency');
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.ownerDocument.activeElement?.textContent).toBe(
      'Preferred currency',
    );

    click('Use USD as my default');
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      'users/set_primary_currency',
      {
        userID,
        expectedRevision: revision,
        currency: 'USD',
      },
    );
    expect(screen.textContent).toContain(
      'USD saved as your preferred currency.',
    );
    expect(screen.ownerDocument.activeElement?.textContent).toContain(
      'USD saved',
    );
  });

  it('keeps an existing currency even if the country suggests another', async () => {
    api.get.mockReturnValue(of({ ...suggestion, primaryCurrency: 'GBP' }));
    await confirmCountry();
    expect(screen.textContent).toContain('Your preferred currency is GBP.');
    expect(screen.textContent).not.toContain('Use USD');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('does not request currency on display or when editing country from the profile', async () => {
    await signIn('US');
    expect(api.get).not.toHaveBeenCalled();
    fixture.componentRef.setInput('doNotHide', true);
    fixture.detectChanges();
    fixture.debugElement
      .query(By.directive(CountryInputComponent))
      .componentInstance.countryIDChange.emit('CA');
    countrySave.next(undefined);
    expect(setUserCountry).toHaveBeenCalledExactlyOnceWith('CA');
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('opens the country picker and skips the suggestion without a currency write', async () => {
    await signIn();
    click('Choose country');
    const picker = fixture.debugElement.query(
      By.directive(CountryInputComponent),
    );
    expect(picker).toBeTruthy();
    expect(setUserCountry).not.toHaveBeenCalled();
    picker.componentInstance.countryIDChange.emit('US');
    countrySave.next(undefined);
    fixture.detectChanges();
    click('Skip');
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.textContent).toContain('Country saved.');
  });

  it('allows a manually chosen global currency without a country suggestion', async () => {
    api.get.mockReturnValue(of({ userID, revision, countryID: 'US' }));
    await confirmCountry();
    const input = screen.querySelector('ion-input');
    expect(input).toBeTruthy();
    input?.dispatchEvent(
      new CustomEvent('ionInput', { detail: { value: 'brl' } }),
    );
    fixture.detectChanges();
    expect(api.post).not.toHaveBeenCalled();
    screen
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      'users/set_primary_currency',
      {
        userID,
        expectedRevision: revision,
        currency: 'BRL',
      },
    );
  });

  it('keeps the country picker retryable without looking up currency after a country-save failure', async () => {
    await signIn();
    click('Yes, confirm country');
    countrySave.error(new Error('Country save failed'));
    fixture.detectChanges();
    expect(screen.querySelector('[role="alert"]')?.textContent).toContain(
      'Couldn’t save your country',
    );
    expect(button('Yes, confirm country')).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each([
    { ...suggestion, userID: 'another-user' },
    { ...suggestion, countryID: 'CA' },
    { ...suggestion, revision: 3 },
  ])(
    'refuses to show confirmation for a mismatched or invalid review (%o)',
    async (untrustedReview) => {
      api.get.mockReturnValue(of(untrustedReview));
      await confirmCountry();
      expect(screen.querySelector('[role="alert"]')?.textContent).toContain(
        'Your profile changed',
      );
      expect(screen.textContent).not.toContain('Use USD');
      expect(api.post).not.toHaveBeenCalled();
    },
  );

  it('retires offered and pending confirmations on an account change', async () => {
    await confirmCountry();
    const oldButton = button('Use USD as my default');
    await signIn('CA', 'another-user');
    oldButton.click();
    expect(screen.textContent).not.toContain('Use USD');
    expect(api.post).not.toHaveBeenCalled();
    expect(api.get).toHaveBeenCalledTimes(1);

    const pendingReview = new Subject();
    api.get.mockReturnValue(pendingReview);
    countrySave = new Subject();
    setUserCountry.mockReturnValue(countrySave);
    await confirmCountry();
    await signIn('CA', 'another-user');
    pendingReview.next(suggestion);
    fixture.detectChanges();
    expect(pendingReview.observed).toBe(false);
    expect(screen.textContent).not.toContain('Use USD');
  });

  it('requires a new review after a stale revision without resubmitting automatically', async () => {
    api.post.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 409 })),
    );
    await confirmCountry();
    click('Use USD as my default');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(screen.querySelector('[role="alert"]')?.textContent).toContain(
      'Review it again',
    );
    expect(screen.textContent).not.toContain('Use USD');

    api.get.mockReturnValue(
      of({
        ...suggestion,
        revision: '9007199254740994',
        primaryCurrency: 'GBP',
      }),
    );
    click('Review currency again');
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(screen.textContent).toContain('Your preferred currency is GBP.');
  });
});

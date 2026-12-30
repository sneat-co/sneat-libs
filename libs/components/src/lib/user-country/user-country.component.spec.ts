import { signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideIonicAngular } from '@ionic/angular/provide';
import { SneatApiService } from '@sneat/api';
import { SneatUserService } from '@sneat/auth-core';
import { ErrorLogger } from '@sneat/core';
import { BehaviorSubject, of, Subject, throwError, Observable } from 'rxjs';
import { CountryInputComponent } from '../country-input';
import { CountriesLoaderService } from '../country-selector';
import { UserCountryComponent } from './user-country.component';

// Runs first: the component caches the detected country for the whole file, so
// the "could not be detected" case must come before any successful detection.
describe('UserCountryComponent card', () => {
  const countries = [
    { id: 'FR', id3: 'FRA', emoji: '🇫🇷', title: 'France' },
    { id: 'DE', id3: 'DEU', emoji: '🇩🇪', title: 'Germany' },
    { id: 'GB', id3: 'GBR', emoji: '🇬🇧', title: 'United Kingdom' },
  ];
  let setUserCountry: ReturnType<typeof vi.fn>;
  let save: Subject<void>;
  let logError: ReturnType<typeof vi.fn>;
  let userState: BehaviorSubject<{
    status: 'authenticated';
    user: { uid: string };
    record?: { countryID?: string };
  }>;
  let fixture: ComponentFixture<UserCountryComponent>;
  let host: HTMLElement;

  // Renders the card with the real country picker and real Ionic elements.
  async function openCard({
    countryID = undefined as string | undefined,
    doNotHide = false,
    detected = of('GB') as Observable<string>,
  } = {}): Promise<void> {
    const get = vi.fn(() => detected);
    userState = new BehaviorSubject<(typeof userState)['value']>({
      status: 'authenticated',
      user: { uid: 'a' },
      record: { countryID },
    });
    TestBed.configureTestingModule({
      imports: [UserCountryComponent],
      providers: [
        {
          provide: ErrorLogger,
          useValue: { logError, logErrorHandler: () => vi.fn() },
        },
        { provide: HttpClient, useValue: { get } },
        {
          provide: SneatApiService,
          useValue: {
            get: () =>
              of({
                userID: 'a',
                countryID: 'GB',
                revision: '1',
                suggestedCurrency: 'GBP',
              }),
          },
        },
        {
          provide: SneatUserService,
          useValue: {
            userState,
            get currentUserID() {
              return userState.value.user.uid;
            },
            setUserCountry,
          },
        },
        {
          provide: CountriesLoaderService,
          useValue: {
            loadFailed: signal(false),
            getCountries: () => Promise.resolve(countries),
            getCountryByID: (id: string) =>
              Promise.resolve(countries.find((c) => c.id === id)),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(UserCountryComponent);
    fixture.componentRef.setInput('doNotHide', doNotHide);
    host = fixture.nativeElement;
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  beforeEach(() => {
    logError = vi.fn();
    save = new Subject<void>();
    setUserCountry = vi.fn(() => save);
  });

  const button = (text: string) =>
    [...host.querySelectorAll<HTMLElement>('ion-button')].find((b) =>
      b.textContent?.includes(text),
    );
  const searchField = () => host.querySelector('sneat-country-input ion-input');
  const dropdown = () =>
    host.querySelector<HTMLElement & { value?: string }>(
      'sneat-country-input ion-select',
    );
  const listed = () =>
    [...host.querySelectorAll<HTMLElement>('ion-item[button]')].map((item) =>
      item.textContent?.trim(),
    );
  const picker = () => host.querySelector('ion-card-content');

  async function pickFromList(title: string): Promise<void> {
    [...host.querySelectorAll<HTMLElement>('ion-item[button]')]
      .find((item) => item.textContent?.includes(title))
      ?.click();
    await settle();
  }

  async function pickFromDropdown(id: string): Promise<void> {
    const select = dropdown();
    if (select) {
      select.value = id;
      select.dispatchEvent(
        new CustomEvent('ionChange', { detail: { value: id } }),
      );
    }
    await settle();
  }

  async function press(text: string): Promise<void> {
    button(text)?.focus();
    button(text)?.click();
    await settle();
  }

  function expectSearchableList(): void {
    expect(searchField()).not.toBeNull();
    expect(dropdown()).toBeNull();
    expect(listed()).toHaveLength(countries.length);
  }

  it('shows the searchable list when the country cannot be detected', async () => {
    await openCard({
      doNotHide: true,
      detected: throwError(() => new Error('offline')),
    });

    expect(TestBed.inject(HttpClient).get).toHaveBeenCalled();
    expectSearchableList();
    expect(button('Back')).toBeUndefined();
  });

  it('shows the searchable list at once on "Choose another country"', async () => {
    await openCard();
    expect(host.textContent).toContain('Is 🇬🇧 United Kingdom your country');
    expect(host.querySelector('sneat-country-input')).toBeNull();

    await press('Choose another country');

    expectSearchableList();
    expect(setUserCountry).not.toHaveBeenCalled();
  });

  it('saves the detected country when the person confirms it, once', async () => {
    await openCard();

    await press('Yes, my primary residence');
    await press('Yes, my primary residence');

    expect(setUserCountry.mock.calls).toEqual([['GB']]);
  });

  it('returns to the empty list after a failed save, so the same country can be chosen again', async () => {
    await openCard();
    await press('Choose another country');
    await pickFromList('France');
    expect(dropdown()?.value).toBe('FR');

    save.error(new Error('save failed'));
    await settle();

    expectSearchableList();
    save = new Subject<void>();
    await pickFromList('France');
    expect(setUserCountry.mock.calls).toEqual([['FR'], ['FR']]);
  });

  it('does the same when the save fails immediately', async () => {
    setUserCountry = vi.fn(() => throwError(() => new Error('save failed')));
    await openCard();
    await press('Choose another country');

    await pickFromList('France');

    expectSearchableList();
    expect(picker()?.hasAttribute('inert')).toBe(false);
  });

  it('returns to the last saved country after a failed save', async () => {
    await openCard({ countryID: 'GB', doNotHide: true });
    await pickFromDropdown('FR');

    save.error(new Error('save failed'));
    await settle();

    expect(dropdown()?.value).toBe('GB');
    expect(button('Retry saving France')).toBeTruthy();
    await pickFromDropdown('GB');
    expect(button('Retry saving France')).toBeUndefined();
    expect(setUserCountry.mock.calls).toEqual([['FR']]);
    save = new Subject<void>();
    await pickFromDropdown('FR');
    expect(setUserCountry.mock.calls).toEqual([['FR'], ['FR']]);
  });

  it('starts no second save while one is running, and accepts one afterwards', async () => {
    await openCard({ doNotHide: true, countryID: 'GB' });
    expect(picker()?.hasAttribute('inert')).toBe(false);

    await pickFromDropdown('FR');
    expect(picker()?.hasAttribute('inert')).toBe(true);
    await pickFromDropdown('DE');
    expect(setUserCountry.mock.calls).toEqual([['FR']]);

    save.next();
    await settle();
    expect(picker()?.hasAttribute('inert')).toBe(false);
    expect(dropdown()?.value).toBe('FR');

    save = new Subject<void>();
    await pickFromDropdown('DE');
    expect(setUserCountry.mock.calls).toEqual([['FR'], ['DE']]);
  });

  it('moves focus to the search field when the list opens', async () => {
    await openCard();

    await press('Choose another country');

    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        searchField()?.querySelector('input'),
      ),
    );
  });

  it('goes back to the question and focuses "Choose another country"', async () => {
    await openCard();
    await press('Choose another country');

    await press('Back');

    expect(host.textContent).toContain('United Kingdom your country');
    expect(host.querySelector('sneat-country-input')).toBeNull();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(button('Choose another country')),
    );
    expect(setUserCountry).not.toHaveBeenCalled();
  });

  // Longer than the delay before the card moves focus.
  const afterFocusDelay = () =>
    new Promise((resolve) => setTimeout(resolve, 200));

  it('puts focus back on the dropdown after a successful save', async () => {
    await openCard({ countryID: 'GB', doNotHide: true });
    // Ionic keeps focus in the popover, outside the card, while it is chosen.
    const popover = document.body.appendChild(document.createElement('div'));
    popover.className = 'select-popover';
    popover.tabIndex = 0;
    popover.focus();
    await pickFromDropdown('FR');

    save.next();
    await settle();
    await afterFocusDelay();
    expect(document.activeElement).toBe(popover); // still closing
    popover.remove();

    await vi.waitFor(() => expect(document.activeElement).toBe(dropdown()));
  });

  it('puts focus back on the dropdown after a failed save', async () => {
    await openCard({ countryID: 'GB', doNotHide: true });
    const before = dropdown();
    before?.focus();
    await pickFromDropdown('FR');

    save.error(new Error('save failed'));
    await settle();

    await vi.waitFor(() => expect(document.activeElement).toBe(dropdown()));
    expect(dropdown()).not.toBe(before);
  });

  it('leaves focus where the person moved it while saving', async () => {
    await openCard({ countryID: 'GB', doNotHide: true });
    dropdown()?.focus();
    await pickFromDropdown('FR');
    const elsewhere = document.body.appendChild(
      document.createElement('button'),
    );
    elsewhere.focus();

    save.next();
    await settle();
    await afterFocusDelay();

    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('ignores a late answer after another person has signed in', async () => {
    await openCard({ countryID: 'GB', doNotHide: true });
    await pickFromDropdown('FR');
    userState.next({
      status: 'authenticated',
      user: { uid: 'b' },
      record: { countryID: 'DE' },
    });
    await settle();
    expect(picker()?.hasAttribute('inert')).toBe(false);

    save.next();
    save.error(new Error('late'));
    await settle();

    expect(dropdown()?.value).toBe('DE');
    expect(logError).not.toHaveBeenCalled();
  });

  it("shows and accepts nothing until a new person's own record arrives", async () => {
    await openCard({ countryID: 'GB', doNotHide: true });

    userState.next({ status: 'authenticated', user: { uid: 'b' } }); // loading
    await settle();

    expect(dropdown()).toBeNull();
    expect(picker()?.hasAttribute('inert')).toBe(true);
    await pickFromList('France');
    expect(setUserCountry).not.toHaveBeenCalled();

    userState.next({
      status: 'authenticated',
      user: { uid: 'b' },
      record: { countryID: 'DE' },
    });
    await settle();

    expect(dropdown()?.value).toBe('DE');
    expect(picker()?.hasAttribute('inert')).toBe(false);
    await pickFromDropdown('FR');
    expect(setUserCountry.mock.calls).toEqual([['FR']]);
  });

  it('replaces the country question with the currency step after registration saves the country', async () => {
    await openCard();
    await press('Yes, my primary residence');
    expect(host.querySelector('ion-card')).not.toBeNull();

    save.next();
    await settle();

    expect(host.textContent).not.toContain('Yes, my primary residence');
    expect(host.textContent).toContain('Use GBP as my default');
  });

  it('ignores a late failure after the card is destroyed', async () => {
    await openCard({ countryID: 'GB', doNotHide: true });
    await pickFromDropdown('FR');
    fixture.destroy();

    save.error(new Error('late'));

    expect(logError).not.toHaveBeenCalled();
  });
});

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
    click('Yes, my primary residence is in United States 🇺🇸');
    countrySave.next(undefined);
    fixture.detectChanges();
  }

  it('only reads the authenticated currency after a successful country save and writes the reviewed revision only on acceptance', async () => {
    await signIn();
    expect(setUserCountry).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();

    click('Yes, my primary residence is in United States 🇺🇸');
    expect(setUserCountry).toHaveBeenCalledExactlyOnceWith('US');
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();

    countrySave.next(undefined);
    fixture.detectChanges();
    expect(api.get).toHaveBeenCalledExactlyOnceWith('users/primary_currency');
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.ownerDocument.activeElement?.textContent?.trim()).toBe(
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

  it('keeps the card mounted when the saved country arrives before the HTTP response', async () => {
    await signIn();
    const heading = screen.querySelector('h2');
    expect(heading?.textContent?.trim()).toBe('Country of residence');
    click('Yes, my primary residence is in United States 🇺🇸');

    await signIn('US');
    expect(screen.querySelector('h2')).toBe(heading);
    expect(screen.textContent).toContain('Saving your country');
    expect(api.get).not.toHaveBeenCalled();

    countrySave.next(undefined);
    fixture.detectChanges();
    expect(screen.querySelector('h2')).toBe(heading);
    expect(heading?.textContent?.trim()).toBe('Preferred currency');
    expect(screen.ownerDocument.activeElement).toBe(heading);
    expect(api.get).toHaveBeenCalledExactlyOnceWith('users/primary_currency');
    expect(api.post).not.toHaveBeenCalled();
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
    click('Choose another country');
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
    click('Yes, my primary residence is in United States 🇺🇸');
    countrySave.error(new Error('Country save failed'));
    fixture.detectChanges();
    expect(screen.querySelector('[role="alert"]')?.textContent).toContain(
      'Couldn’t save your country',
    );
    expect(
      button('Yes, my primary residence is in United States 🇺🇸'),
    ).toBeTruthy();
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
      expect(screen.querySelector('[role="alert"]')?.textContent).toMatch(
        /Your (profile|country) changed/,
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
    expect(screen.ownerDocument.activeElement?.textContent?.trim()).toBe(
      'Preferred currency',
    );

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

  it('cancels a pending currency lookup when the same account receives a new country', async () => {
    const pendingReview = new Subject();
    api.get.mockReturnValueOnce(pendingReview);
    await confirmCountry();
    await signIn('CA');
    pendingReview.next(suggestion);
    fixture.detectChanges();
    expect(pendingReview.observed).toBe(false);
    expect(screen.textContent).toContain('Your country changed');
    expect(screen.textContent).not.toContain('Use USD');
    expect(api.get).toHaveBeenCalledTimes(1);

    api.get.mockReturnValue(
      of({
        ...suggestion,
        countryID: 'CA',
        suggestedCurrency: 'CAD',
        revision: '2',
      }),
    );
    click('Review currency again');
    expect(screen.ownerDocument.activeElement?.textContent?.trim()).toBe(
      'Preferred currency',
    );
    click('Use CAD as my default');
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      'users/set_primary_currency',
      {
        userID,
        expectedRevision: '2',
        currency: 'CAD',
      },
    );
  });

  it('invalidates an already displayed suggestion when the same account changes country', async () => {
    await confirmCountry();
    const oldButton = button('Use USD as my default');
    await signIn('CA');
    oldButton.click();
    expect(screen.textContent).not.toContain('Use USD');
    expect(screen.textContent).toContain('Canada');
    expect(api.post).not.toHaveBeenCalled();
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('keeps a manual choice through a failed write and a fresh review', async () => {
    const pendingSave = new Subject();
    api.post.mockReturnValueOnce(pendingSave);
    await confirmCountry();
    click('Choose currency');
    function submitForm(): void {
      screen
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { cancelable: true }));
      fixture.detectChanges();
    }
    screen
      .querySelector('ion-input')
      ?.dispatchEvent(
        new CustomEvent('ionInput', { detail: { value: 'eur' } }),
      );
    fixture.detectChanges();
    submitForm();
    pendingSave.error(new HttpErrorResponse({ status: 409 }));
    fixture.detectChanges();
    expect(screen.ownerDocument.activeElement?.textContent?.trim()).toBe(
      'Preferred currency',
    );

    const pendingReview = new Subject();
    api.get.mockReturnValueOnce(pendingReview);
    click('Review currency again');
    expect(screen.ownerDocument.activeElement?.textContent?.trim()).toBe(
      'Preferred currency',
    );
    pendingReview.next({ ...suggestion, revision: '2' });
    fixture.detectChanges();
    expect(screen.querySelector<HTMLInputElement>('ion-input')?.value).toBe(
      'EUR',
    );
    expect(api.post).toHaveBeenCalledTimes(1);
    submitForm();
    expect(api.post).toHaveBeenLastCalledWith('users/set_primary_currency', {
      userID,
      expectedRevision: '2',
      currency: 'EUR',
    });
  });

  it('allows correcting the country and retains the selection if its save fails', async () => {
    await confirmCountry();
    click('Change country');
    expect(screen.textContent).not.toContain('Use USD');
    const failedSave = new Subject<void>();
    setUserCountry.mockReturnValueOnce(failedSave);
    const picker = () =>
      fixture.debugElement.query(By.directive(CountryInputComponent))
        .componentInstance;
    picker().countryIDChange.emit('CA');
    failedSave.error(new Error('Network failed'));
    fixture.detectChanges();
    expect(picker().countryID).toBe('CA');
    expect(api.get).toHaveBeenCalledTimes(1);

    const retriedSave = new Subject<void>();
    setUserCountry.mockReturnValueOnce(retriedSave);
    api.get.mockReturnValueOnce(
      of({
        ...suggestion,
        countryID: 'CA',
        suggestedCurrency: 'CAD',
        revision: '2',
      }),
    );
    click('Retry saving Canada');
    retriedSave.next(undefined);
    fixture.detectChanges();
    expect(setUserCountry).toHaveBeenLastCalledWith('CA');
    expect(screen.textContent).toContain('Use CAD as my default');
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('leaves focus outside the card when a delayed save completes', async () => {
    const outsideInput = screen.ownerDocument.createElement('input');
    screen.ownerDocument.body.append(outsideInput);
    try {
      await signIn();
      click('Yes, my primary residence is in United States 🇺🇸');
      outsideInput.focus();
      countrySave.next(undefined);
      fixture.detectChanges();
      expect(screen.ownerDocument.activeElement).toBe(outsideInput);
      expect(screen.textContent).toContain('Use USD as my default');
    } finally {
      outsideInput.remove();
    }
  });

  it.each([undefined, '--'])(
    'returns to country confirmation if the authenticated review has no country (%s)',
    async (countryID) => {
      api.get.mockReturnValueOnce(
        of({ ...suggestion, countryID, suggestedCurrency: undefined }),
      );
      await confirmCountry();
      expect(screen.textContent).not.toContain('Preferred currency');
      expect(screen.textContent).not.toContain('Country saved');
      expect(screen.querySelector('sneat-country-input')).toBeTruthy();
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(api.post).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, '--'])(
    'retires pending or displayed currency when the same profile loses its confirmed country (%s)',
    async (missingCountry) => {
      const pending = new Subject();
      api.get.mockReturnValueOnce(pending);
      await confirmCountry();
      // While the saved country propagates, a repeated unknown snapshot is harmless.
      await signIn();
      expect(pending.observed).toBe(true);
      await signIn('US');
      await signIn(missingCountry);
      pending.next(suggestion);
      expect(pending.observed).toBe(false);
      expect(screen.querySelector('sneat-country-input')).toBeTruthy();

      click('Back');
      click('Yes, my primary residence is in United States 🇺🇸');
      const freshCountrySave = countrySave;
      freshCountrySave.next(undefined);
      fixture.detectChanges();
      const staleButton = button('Use USD as my default');
      await signIn('US');
      await signIn(missingCountry);
      staleButton.click();
      expect(screen.textContent).not.toContain('Preferred currency');
      expect(screen.textContent).not.toContain('Country saved');
      expect(screen.querySelector('sneat-country-input')).toBeTruthy();
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(api.post).not.toHaveBeenCalled();
    },
  );
});

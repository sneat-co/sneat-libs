import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { ErrorLogger } from '@sneat/core';
import { SneatUserService } from '@sneat/auth-core';
import { ClassName } from '@sneat/ui';
import {
  of,
  throwError,
  BehaviorSubject,
  NEVER,
  Observable,
  Subject,
} from 'rxjs';
import { UserCountryComponent } from './user-country.component';
import { CountriesLoaderService } from '../country-selector';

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
    userState = new BehaviorSubject({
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
          provide: SneatUserService,
          useValue: { userState, setUserCountry },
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
    userState.next({ user: { uid: 'b' }, record: { countryID: 'DE' } });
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

    userState.next({ user: { uid: 'b' } }); // loading
    await settle();

    expect(dropdown()).toBeNull();
    expect(picker()?.hasAttribute('inert')).toBe(true);
    await pickFromList('France');
    expect(setUserCountry).not.toHaveBeenCalled();

    userState.next({ user: { uid: 'b' }, record: { countryID: 'DE' } });
    await settle();

    expect(dropdown()?.value).toBe('DE');
    expect(picker()?.hasAttribute('inert')).toBe(false);
    await pickFromDropdown('FR');
    expect(setUserCountry.mock.calls).toEqual([['FR']]);
  });

  it('disappears after a successful save with the default visibility', async () => {
    await openCard();
    await press('Yes, my primary residence');
    expect(host.querySelector('ion-card')).not.toBeNull();

    save.next();
    await settle();

    expect(host.querySelector('ion-card')).toBeNull();
  });

  it('ignores a late failure after the card is destroyed', async () => {
    await openCard({ countryID: 'GB', doNotHide: true });
    await pickFromDropdown('FR');
    fixture.destroy();

    save.error(new Error('late'));

    expect(logError).not.toHaveBeenCalled();
  });
});

describe('UserCountryComponent', () => {
  let component: UserCountryComponent;
  let fixture: ComponentFixture<UserCountryComponent>;
  let httpClient: { get: ReturnType<typeof vi.fn> };
  let userService: {
    userState: BehaviorSubject<{ record?: { countryID?: string } }>;
    user$: BehaviorSubject<unknown>;
    userChanged: BehaviorSubject<unknown>;
    setUserCountry: ReturnType<typeof vi.fn>;
  };
  let errorLogger: {
    logError: ReturnType<typeof vi.fn>;
    logErrorHandler: ReturnType<typeof vi.fn>;
  };
  let countriesLoader: {
    getCountryByID: ReturnType<typeof vi.fn>;
    getCountries: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    httpClient = {
      get: vi.fn(() => of('US')),
    };

    userService = {
      userState: new BehaviorSubject<{ record?: { countryID?: string } }>({
        record: undefined,
      }),
      user$: new BehaviorSubject({}),
      userChanged: new BehaviorSubject(undefined),
      setUserCountry: vi.fn(() => of({})),
    };

    errorLogger = {
      logError: vi.fn(),
      logErrorHandler: () => vi.fn(),
    };

    countriesLoader = {
      getCountryByID: vi.fn(() =>
        Promise.resolve({
          id: 'US',
          emoji: '🇺🇸',
          title: 'United States',
        }),
      ),
      getCountries: vi.fn(() => Promise.resolve([])),
    };

    await TestBed.configureTestingModule({
      imports: [UserCountryComponent],
      providers: [
        { provide: ClassName, useValue: 'TestComponent' },
        { provide: ErrorLogger, useValue: errorLogger },
        { provide: HttpClient, useValue: httpClient },
        { provide: SneatUserService, useValue: userService },
        { provide: CountriesLoaderService, useValue: countriesLoader },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    })
      .overrideComponent(UserCountryComponent, {
        set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA], template: '' },
      })
      .compileComponents();
    fixture = TestBed.createComponent(UserCountryComponent);
    component = fixture.componentInstance;

    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should track user record and update userCountryID', () => {
    userService.userState.next({ record: { countryID: 'UA' } });
    expect(component['$userCountryID']()).toBe('UA');
  });

  it('should set userCountryID to "--" when record has no countryID', () => {
    userService.userState.next({ record: {} });
    expect(component['$userCountryID']()).toBe('--');
  });

  it('should call setCountry when onCountryOfResidenceChanged is invoked', () => {
    const setCountrySpy = vi.spyOn(
      component as unknown as { setCountry(countryID?: string): void },
      'setCountry',
    );
    component['onCountryOfResidenceChanged']('US');
    expect(setCountrySpy).toHaveBeenCalledWith('US', false);
  });

  it('should set user country when setCountry is called with valid countryID', () => {
    userService.setUserCountry.mockReturnValue(NEVER);
    component['setCountry']('US');
    expect(component['$saving']()).toBe(true);
    expect(userService.setUserCountry).toHaveBeenCalledWith('US');
  });

  it('should not set country when countryID is undefined', () => {
    component['setCountry'](undefined);
    expect(userService.setUserCountry).not.toHaveBeenCalled();
  });

  it('should handle error when setting user country fails', () => {
    const error = new Error('Set country failed');
    userService.setUserCountry = vi.fn(() => throwError(() => error));

    component['setCountry']('US');

    expect(errorLogger.logError).toHaveBeenCalledWith(
      error,
      'UserCountryComponent: Failed to set user country',
    );
  });

  it('should compute userHasCountry correctly', () => {
    component['$userCountryID'].set('US');
    expect(component['$userHasCountry']()).toBe(true);

    component['$userCountryID'].set('--');
    expect(component['$userHasCountry']()).toBe(false);

    component['$userCountryID'].set('');
    expect(component['$userHasCountry']()).toBe(false);
  });

  it('should initialize with default values', () => {
    expect(component['$ipCountryID']()).toBe('');
    expect(component['$ipCountry']()).toBeUndefined();
    expect(component['isCountryDetectionStarted']).toBe(false);
    expect(component['$detectingCountry']()).toBe(false);
    expect(component['$saving']()).toBe(false);
    expect(component.doNotHide()).toBe(false);
  });
});

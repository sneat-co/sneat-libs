import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { ErrorLogger } from '@sneat/core';
import { SneatUserService } from '@sneat/auth-core';
import { ClassName } from '@sneat/ui';
import { of, throwError, BehaviorSubject } from 'rxjs';
import { UserCountryComponent } from './user-country.component';
import { CountriesLoaderService } from '../country-selector';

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
    expect(setCountrySpy).toHaveBeenCalledWith('US');
  });

  it('should set user country when setCountry is called with valid countryID', () => {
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

describe('UserCountryComponent card', () => {
  const setUserCountry = vi.fn(() => of({}));

  async function openCard(): Promise<{
    fixture: ComponentFixture<UserCountryComponent>;
    host: HTMLElement;
  }> {
    setUserCountry.mockClear();
    await TestBed.configureTestingModule({
      imports: [UserCountryComponent],
      providers: [
        { provide: ErrorLogger, useValue: { logError: vi.fn() } },
        { provide: HttpClient, useValue: { get: () => of('GB') } },
        {
          provide: SneatUserService,
          useValue: {
            userState: new BehaviorSubject({ record: {} }),
            setUserCountry,
          },
        },
        {
          provide: CountriesLoaderService,
          useValue: {
            getCountryByID: () =>
              Promise.resolve({
                id: 'GB',
                emoji: '🇬🇧',
                title: 'United Kingdom',
              }),
          },
        },
      ],
    })
      .overrideComponent(UserCountryComponent, {
        set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
    const fixture = TestBed.createComponent(UserCountryComponent);
    fixture.componentRef.setInput('doNotHide', true);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement };
  }

  const button = (host: HTMLElement, text: string) =>
    [...host.querySelectorAll<HTMLElement>('ion-button')].find((b) =>
      b.textContent?.includes(text),
    );

  it('opens the full country list when the detected country is wrong', async () => {
    const { fixture, host } = await openCard();
    expect(host.textContent).toContain('United Kingdom');
    expect(host.querySelector('sneat-country-input')).toBeNull();

    button(host, 'Choose another country')?.click();
    fixture.detectChanges();

    expect(host.querySelector('sneat-country-input')).not.toBeNull();
    expect(setUserCountry).not.toHaveBeenCalled();
  });

  it('saves the detected country when the person confirms it', async () => {
    const { host } = await openCard();
    button(host, 'Yes, my primary residence')?.click();
    expect(setUserCountry).toHaveBeenCalledWith('GB');
  });
});

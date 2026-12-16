import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NavController } from '@ionic/angular';
import { SneatAuthStateService } from '@sneat/auth-core';
import { ErrorLogger } from '@sneat/core';
import { Subject, BehaviorSubject, of, throwError } from 'rxjs';
import {
  ISneatAuthState,
  ISneatUserState,
  SneatUserService,
} from '@sneat/auth-core';
import { provideAuthUiConfig } from '../login-page/auth-ui-config';
import { SignInFromEmailLinkPageComponent } from './sign-in-from-email-link-page.component';

describe('SignInFromEmailLinkPageComponent', () => {
  const returnTo = '/subscribe?plan=pro&period=yearly&checkout=test';
  const navigateRoot = vi.fn().mockResolvedValue(true);
  const signInWithEmailLink = vi.fn().mockReturnValue(of({}));
  const logError = vi.fn();
  let fixture: ComponentFixture<SignInFromEmailLinkPageComponent>;

  beforeEach(async () => {
    localStorage.removeItem('emailForSignIn');
    navigateRoot.mockReset().mockResolvedValue(true);
    signInWithEmailLink.mockReset().mockReturnValue(of({}));
    logError.mockClear();
    await TestBed.configureTestingModule({
      imports: [SignInFromEmailLinkPageComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({ returnTo }) },
          },
        },
        { provide: ErrorLogger, useValue: { logError } },
        { provide: SneatAuthStateService, useValue: { signInWithEmailLink } },
        { provide: NavController, useValue: { navigateRoot } },
      ],
    })
      .overrideComponent(SignInFromEmailLinkPageComponent, {
        set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
  });

  afterEach(() => localStorage.removeItem('emailForSignIn'));

  function create(): HTMLElement {
    fixture = TestBed.createComponent(SignInFromEmailLinkPageComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function typeEmail(root: HTMLElement, value: string): void {
    root
      .querySelector('ion-input')
      ?.dispatchEvent(new CustomEvent('ionInput', { detail: { value } }));
    fixture.detectChanges();
  }

  function submit(root: HTMLElement): void {
    const event = new Event('submit', { cancelable: true });
    root.querySelector('form')?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    fixture.detectChanges();
  }

  it('uses the address typed in a fresh browser and keeps the safe return path', () => {
    const root = create();
    expect(signInWithEmailLink).not.toHaveBeenCalled();
    typeEmail(root, 'invalid');
    submit(root);
    expect(signInWithEmailLink).not.toHaveBeenCalled();

    typeEmail(root, '  member@example.com ');
    submit(root);
    expect(signInWithEmailLink).toHaveBeenCalledExactlyOnceWith(
      'member@example.com',
    );
    expect(navigateRoot).toHaveBeenCalledExactlyOnceWith(returnTo);
  });

  it('tries the saved address once and allows correction after a failed attempt', () => {
    const pending = new Subject();
    signInWithEmailLink.mockReturnValueOnce(pending);
    localStorage.setItem('emailForSignIn', 'saved@example.com');
    const root = create();
    submit(root);
    expect(signInWithEmailLink).toHaveBeenCalledExactlyOnceWith(
      'saved@example.com',
    );

    pending.error(new Error('private@example.com: secret action code'));
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain(
      'request a new one',
    );
    expect(root.textContent).not.toContain('secret action code');
    expect(logError).not.toHaveBeenCalled();
    expect(navigateRoot).not.toHaveBeenCalled();

    typeEmail(root, 'correct@example.com');
    submit(root);
    expect(signInWithEmailLink).toHaveBeenLastCalledWith('correct@example.com');
    expect(navigateRoot).toHaveBeenCalledExactlyOnceWith(returnTo);
  });

  it('shows an actionable retry when a manually entered address fails', () => {
    signInWithEmailLink.mockReturnValueOnce(
      throwError(() => new Error('SDK details')),
    );
    const root = create();
    typeEmail(root, 'member@example.com');
    submit(root);
    expect(root.querySelector('[role=alert]')?.textContent).toContain(
      'Check your email address and try again',
    );
    const retryLink = Array.from(root.querySelectorAll('ion-button')).find(
      (btn) => (btn as HTMLElement & { routerLink?: string }).routerLink === '/login',
    );
    expect(retryLink).toBeTruthy();
    expect(root.textContent).not.toContain('SDK details');
    expect(logError).not.toHaveBeenCalled();
    expect(navigateRoot).not.toHaveBeenCalled();
  });

  it('retries navigation without using the email link again', async () => {
    navigateRoot.mockResolvedValueOnce(false);
    const root = create();
    typeEmail(root, 'member@example.com');
    submit(root);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain(
      'You’re signed in',
    );
    root.querySelector('ion-button')?.click();
    expect(navigateRoot).toHaveBeenCalledTimes(2);
    expect(signInWithEmailLink).toHaveBeenCalledTimes(1);
  });

  it('waits for matching account readiness and uses AUTH_UI_CONFIG postAuthFallback when returnTo is absent', async () => {
    const authState$ = new BehaviorSubject<ISneatAuthState>({
      status: 'notAuthenticated',
      loadingPhase: 'ready',
    });
    const userState$ = new BehaviorSubject<ISneatUserState>({
      status: 'notAuthenticated',
    });
    const retryUserRecordInitialization = vi.fn();

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [SignInFromEmailLinkPageComponent],
      providers: [
        provideAuthUiConfig({ postAuthFallback: () => '/app' }),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({}) } },
        },
        { provide: ErrorLogger, useValue: { logError } },
        {
          provide: SneatAuthStateService,
          useValue: { signInWithEmailLink, authState: authState$.asObservable() },
        },
        {
          provide: SneatUserService,
          useValue: {
            userState: userState$.asObservable(),
            retryUserRecordInitialization,
          },
        },
        { provide: NavController, useValue: { navigateRoot } },
      ],
    })
      .overrideComponent(SignInFromEmailLinkPageComponent, {
        set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();

    const root = create();
    typeEmail(root, 'member@example.com');
    submit(root);

    // Not ready yet -> does not navigate prematurely.
    expect(navigateRoot).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Preparing your account');

    const user = { uid: 'u1', isAnonymous: false } as ISneatAuthState['user'];
    authState$.next({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 't1',
      user,
    });
    userState$.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      userRecordStatus: 'failed',
    });
    fixture.detectChanges();
    expect(navigateRoot).not.toHaveBeenCalled();
    expect(root.querySelector('[role=alert]')).toBeTruthy();

    root.querySelector('ion-button')?.click();
    expect(retryUserRecordInitialization).toHaveBeenCalledOnce();

    userState$.next({
      status: 'authenticated',
      user: user as ISneatUserState['user'],
      record: { title: 'Member' },
      userRecordStatus: 'ready',
    });
    fixture.detectChanges();
    expect(navigateRoot).toHaveBeenCalledExactlyOnceWith('/app');
  });
});

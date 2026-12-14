import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NavController } from '@ionic/angular';
import { SneatAuthStateService } from '@sneat/auth-core';
import { ErrorLogger } from '@sneat/core';
import { Subject, of, throwError } from 'rxjs';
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
    expect(root.querySelector('[routerLink="/login"]')).toBeTruthy();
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
});

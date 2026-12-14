import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SneatApiService } from '@sneat/api';
import {
  SneatAuthStateService,
  SneatUserService,
  UserRecordService,
} from '@sneat/auth-core';
import {
  APP_INFO,
  AnalyticsService,
  ErrorLogger,
  SNEAT_FIREBASE_AUTH,
} from '@sneat/core';
import { RANDOM_ID_OPTIONS } from '@sneat/random';
import { ToastController } from '@ionic/angular';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { TelegramLoginConfig } from './telegram-login-config';
import { AuthPanelComponent } from './auth-panel.component';
import { EmailLoginFormComponent } from './email-login-form/email-login-form.component';

describe('AuthPanelComponent composition', () => {
  it('renders real auth children with the panel-owned random ID provider', async () => {
    const user = { uid: 'buyer', isAnonymous: false };
    const authState = new BehaviorSubject({
      status: 'authenticated',
      loadingPhase: 'ready',
      token: 'buyer-token',
      user,
    });
    const userState = new BehaviorSubject({
      status: 'authenticated',
      user,
      record: { title: 'Buyer' },
      userRecordStatus: 'ready',
    });
    const logger = { logError: vi.fn(), logErrorHandler: () => vi.fn() };

    await TestBed.configureTestingModule({
      imports: [AuthPanelComponent],
      providers: [
        provideRouter([]),
        {
          provide: SneatAuthStateService,
          useValue: {
            authState,
            authStatus: of('authenticated'),
            pendingCredentialLinkChanges: of(undefined),
            signInFailureChanges: of(undefined),
            dismissSignInFailure: vi.fn(),
            reportSignInFailure: vi.fn(),
            signInWith: vi.fn(),
          },
        },
        {
          provide: SneatUserService,
          useValue: {
            userState,
            onUserSignedIn: vi.fn(),
            retryUserRecordInitialization: vi.fn(),
          },
        },
        { provide: APP_INFO, useValue: {} },
        { provide: AnalyticsService, useValue: { logEvent: vi.fn() } },
        { provide: ErrorLogger, useValue: logger },
        { provide: SNEAT_FIREBASE_AUTH, useValue: {} },
        {
          provide: SneatApiService,
          useValue: { postAsAnonymous: () => NEVER },
        },
        {
          provide: UserRecordService,
          useValue: { initUserRecord: () => NEVER },
        },
        { provide: ToastController, useValue: { create: vi.fn() } },
        { provide: RANDOM_ID_OPTIONS, useValue: { len: 9 } },
        { provide: TelegramLoginConfig, useValue: { botID: '' } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AuthPanelComponent);
    fixture.componentRef.setInput('initialMode', 'sign-up');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const widget = element.querySelector('sneat-sign-in');
    await vi.waitFor(() =>
      expect(widget?.shadowRoot?.querySelector('.provider')).toBeTruthy(),
    );
    const slot = widget?.shadowRoot?.querySelector<HTMLSlotElement>(
      'slot[name=email-form]',
    );
    const email = element.querySelector('sneat-email-login-form');
    expect(email).not.toBeNull();
    expect(slot?.assignedElements()[0].contains(email)).toBe(true);
    expect(
      fixture.nativeElement.querySelector('sneat-login-with-telegram'),
    ).not.toBeNull();
    const emailForm = fixture.debugElement.query(
      (element) => element.componentInstance instanceof EmailLoginFormComponent,
    ).componentInstance as EmailLoginFormComponent;
    expect((emailForm as unknown as { sign: () => 'in' | 'up' }).sign()).toBe(
      'up',
    );
    fixture.destroy();
    TestBed.resetTestingModule();
  });
});

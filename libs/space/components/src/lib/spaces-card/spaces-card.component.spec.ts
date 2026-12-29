import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ToastController } from '@ionic/angular';

import { SpacesCardComponent } from './spaces-card.component';
import { RouterTestingModule } from '@angular/router/testing';
import { Router } from '@angular/router';
import {
  ISneatUserState,
  SneatAuthStateService,
  SneatUserService,
} from '@sneat/auth-core';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { SpaceNavService, SpaceService } from '@sneat/space-services';
import { UserRequiredFieldsService } from '@sneat/auth-ui';
import { ErrorLogger } from '@sneat/core';
import { AnalyticsService } from '@sneat/core';
import { BehaviorSubject, map, Subject } from 'rxjs';
import { of, throwError } from 'rxjs';
import { SNEAT_FIREBASE_AUTH } from '@sneat/core';
import { Firestore } from 'firebase/firestore';

describe('SpacesCardComponent', () => {
  let component: SpacesCardComponent;
  let fixture: ComponentFixture<SpacesCardComponent>;
  let userState$: BehaviorSubject<ISneatUserState>;
  let createSpace: ReturnType<typeof vi.fn>;
  let navigateToSpace: ReturnType<typeof vi.fn>;

  function createCard(
    groupKind?: 'housemates' | 'friends',
  ): SpacesCardComponent {
    const card = TestBed.runInInjectionContext(() => new SpacesCardComponent());
    card.spaceType = 'group';
    card.groupKind = groupKind;
    card.ngOnInit();
    TestBed.tick();
    return card;
  }

  // The spec emits user states; a signed-in state with a record is a ready
  // account (userRecordStatus "ready", a permanent identity, a token) unless
  // a test says otherwise, as isSneatAccountReady requires.
  function normalised(us: ISneatUserState): ISneatUserState {
    const user = us.user ? { isAnonymous: false, ...us.user } : us.user;
    return {
      ...us,
      user,
      ...(us.record && !us.userRecordStatus
        ? { userRecordStatus: 'ready' as const }
        : {}),
    } as ISneatUserState;
  }
  function readyUserState() {
    return userState$.pipe(map(normalised));
  }
  function authStateFromUser() {
    return userState$.pipe(
      map(normalised),
      map((us) =>
        us.status === 'authenticated' && us.user
          ? {
              status: 'authenticated',
              loadingPhase: 'ready',
              token: 'test-token',
              user: us.user,
            }
          : { status: us.status },
      ),
    );
  }

  beforeEach(async () => {
    sessionStorage.clear();
    userState$ = new BehaviorSubject<ISneatUserState>({
      status: 'authenticating',
    });
    createSpace = vi.fn(() =>
      of({
        id: 'home-1',
        type: 'group',
        brief: {
          title: 'Our home',
          type: 'group',
          groupKind: 'housemates',
        },
      }),
    );
    navigateToSpace = vi.fn(() => Promise.resolve());
    await TestBed.configureTestingModule({
      imports: [
        SpacesCardComponent,
        RouterTestingModule,
        HttpClientTestingModule,
      ],
      providers: [
        { provide: SpaceService, useValue: { createSpace } },
        {
          provide: SpaceNavService,
          useValue: { navigateToSpace },
        },
        // The card now embeds the real SpacesListComponent, which injects this.
        { provide: UserRequiredFieldsService, useValue: { open: vi.fn() } },
        {
          provide: SneatUserService,
          useValue: { userState: readyUserState(), currentUserID: undefined },
        },
        {
          provide: SneatAuthStateService,
          useValue: { authState: authStateFromUser() },
        },
        {
          provide: ErrorLogger,
          useValue: {
            logError: vi.fn(),
            logErrorHandler: vi.fn(() => vi.fn()),
          },
        },
        { provide: AnalyticsService, useValue: { logEvent: vi.fn() } },
        {
          provide: SNEAT_FIREBASE_AUTH,
          useValue: {
            onIdTokenChanged: vi.fn(() => () => void 0),
            onAuthStateChanged: vi.fn(() => () => void 0),
          },
        },
        { provide: Firestore, useValue: {} },
        {
          provide: ToastController,
          useValue: {
            create: vi.fn().mockResolvedValue({ present: vi.fn() }),
          },
        },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SpacesCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('uses the shared blue card-header treatment', () => {
    const header = fixture.nativeElement.querySelector(
      'ion-card > ion-item',
    ) as HTMLElement;

    expect(header.classList.contains('sneat-card-header')).toBe(true);
    expect(header.getAttribute('lines')).toBe('full');
  });

  // Regression guard: before the fix the card stayed on "Authenticating..." even
  // after the user record loaded, because it mutated fields in a subscription and
  // relied on Zone change detection. With signals the derived `spaces` must react
  // to a later (async, e.g. Firestore) userState emission — which is what makes
  // the view repaint under OnPush, with or without Zone. (We assert the reactive
  // signal rather than the Ionic shadow DOM, which jsdom does not render.)
  it('reactively derives spaces when the user record emits later', async () => {
    const c = component as unknown as {
      spaces(): readonly { id: string; brief: { title: string } }[] | undefined;
    };
    expect(c.spaces()).toBeUndefined(); // record not loaded yet

    userState$.next({
      status: 'authenticated',
      user: {
        uid: 'u1',
        isAnonymous: false,
        emailVerified: true,
        providerData: [],
      } as ISneatUserState['user'],
      record: {
        title: 'Test User',
        spaces: {
          s1: { title: 'Family', type: 'family', roles: ['creator'] },
        },
      },
    } as ISneatUserState);

    await fixture.whenStable();
    expect(c.spaces()?.[0]?.brief?.title).toBe('Family');
  });

  it('restores a draft on the unfiltered card and creates a top-level group', () => {
    fixture.componentRef.destroy();
    const unfilteredCard = () => {
      const card = TestBed.runInInjectionContext(
        () => new SpacesCardComponent(),
      );
      card.ngOnInit();
      TestBed.tick();
      return card;
    };
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    userState$.next({ status: 'notAuthenticated' });
    const guest = unfilteredCard();
    guest['spaceName'].set('Friday regulars');
    guest['addSpace']();
    TestBed.tick();
    const requestID = guest['pendingCreation']()?.request.requestID;
    expect(requestID).toBeTruthy();
    expect(createSpace).not.toHaveBeenCalled();

    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: {
        title: 'Owner',
        spaces: {
          home: { title: 'Home', type: 'family', roles: ['owner'] },
        },
      },
    } as ISneatUserState);
    const card = unfilteredCard();
    expect(card['spaces']()?.map((space) => space.id)).toEqual(['home']);
    expect(card['spaceName']()).toBe('Friday regulars');
    expect(createSpace).not.toHaveBeenCalled();

    card['addSpace']();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledExactlyOnceWith({
      title: 'Friday regulars',
      type: 'group',
      requestID,
      groupKind: undefined,
    });
    expect(navigateToSpace).toHaveBeenCalledOnce();
  });

  it('uses neutral copy while preserving a group/housemates creation request', () => {
    fixture.componentRef.destroy();
    component.spaceType = 'group';
    component.groupKind = 'housemates';
    userState$.next({
      status: 'authenticated',
      user: { uid: 'u1' },
      record: {
        title: 'Test User',
        spaces: {
          home: {
            title: 'Our home',
            type: 'group',
            groupKind: 'housemates',
            roles: ['owner'],
            userContactID: 'u1',
          },
          friends: {
            title: 'Friends',
            type: 'group',
            groupKind: 'friends',
            roles: ['owner'],
            userContactID: 'u1',
          },
        },
      },
    } as ISneatUserState);
    TestBed.tick();

    const card = createCard('housemates');
    const internal = card as unknown as {
      spaces(): readonly { id: string }[] | undefined;
      spaceName: { set(value: string): void };
      addSpace(): void;
      newSpaceNamePlaceholder: string;
      addSpaceHelp: string;
    };
    expect(internal.newSpaceNamePlaceholder).toBe('New space name');
    expect(internal.addSpaceHelp).toBe(
      'Enter a space name and click "Create" to add it.',
    );
    expect(internal.spaces()?.map(({ id }) => id)).toEqual(['home']);
    internal.spaceName.set('New home');
    internal.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledWith({
      type: 'group',
      groupKind: 'housemates',
      title: 'New home',
      requestID: expect.any(String),
    });
    expect(navigateToSpace).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'home-1', type: 'group' }),
      'forward',
    );
  });

  it('preserves a signed-out draft through login and creates it exactly once', () => {
    fixture.componentRef.destroy();
    const router = TestBed.inject(Router);
    const navigateToLogin = vi
      .spyOn(router, 'navigate')
      .mockResolvedValue(true);
    userState$.next({ status: 'notAuthenticated' });
    const signedOutCard = createCard('housemates') as unknown as {
      spaceName: { (): string; set(value: string): void };
      addSpace(): void;
    };
    signedOutCard.spaceName.set('Our new home');
    signedOutCard.addSpace();
    signedOutCard.addSpace();
    TestBed.tick();

    expect(createSpace).not.toHaveBeenCalled();
    expect(navigateToLogin).toHaveBeenCalledTimes(1);
    expect(navigateToLogin).toHaveBeenCalledWith(['login'], {
      fragment: '/',
      queryParams: {
        reason: 'Sign in to create this space',
        reasonDetail:
          'Your space name will be waiting when you return in this tab. A sign-in link opened elsewhere starts without it.',
      },
    });
    expect(signedOutCard.spaceName()).toBe('Our new home');

    const restoredCard = createCard('housemates') as unknown as {
      spaceName(): string;
    };
    expect(restoredCard.spaceName()).toBe('Our new home');
    expect(navigateToLogin).toHaveBeenCalledTimes(1);
    expect(createSpace).not.toHaveBeenCalled();

    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    TestBed.tick();

    expect(createSpace).not.toHaveBeenCalled();
    expect(restoredCard.spaceName()).toBe('Our new home');

    (restoredCard as unknown as { addSpace(): void }).addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(createSpace).toHaveBeenCalledWith({
      type: 'group',
      groupKind: 'housemates',
      title: 'Our new home',
      requestID: expect.any(String),
    });
    expect(navigateToSpace).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'home-1', type: 'group' }),
      'forward',
    );
    expect(sessionStorage.length).toBe(0);

    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);
  });

  it('lets a retained page explicitly finish after authentication', async () => {
    fixture.componentRef.destroy();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    userState$.next({ status: 'notAuthenticated' });
    const card = createCard('housemates') as unknown as {
      adding(): boolean;
      spaceName: { set(value: string): void };
      addSpace(): void;
    };
    card.spaceName.set('Cached-page home');
    card.addSpace();
    expect(card.adding()).toBe(true);

    await Promise.resolve();
    expect(card.adding()).toBe(false);

    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    TestBed.tick();
    expect(createSpace).not.toHaveBeenCalled();

    card.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);
  });

  it('lets a retained card create another space after a successful request', () => {
    fixture.componentRef.destroy();
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    const card = createCard() as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
    };

    card.spaceName.set('First space');
    card.addSpace();
    TestBed.tick();
    card.spaceName.set('Second space');
    card.addSpace();
    TestBed.tick();

    expect(createSpace).toHaveBeenCalledTimes(2);
    expect(createSpace).toHaveBeenNthCalledWith(1, {
      type: 'group',
      groupKind: undefined,
      title: 'First space',
      requestID: expect.any(String),
    });
    expect(createSpace).toHaveBeenNthCalledWith(2, {
      type: 'group',
      groupKind: undefined,
      title: 'Second space',
      requestID: expect.any(String),
    });
    // Each new space is its own request.
    expect(createSpace.mock.calls[0][0].requestID).not.toBe(
      createSpace.mock.calls[1][0].requestID,
    );
    expect(navigateToSpace).toHaveBeenCalledTimes(2);
  });

  it('lets only one reconstructed card claim the pending creation', () => {
    fixture.componentRef.destroy();
    const response$ = new Subject<{
      id: string;
      type: 'group';
      brief: { title: string; type: 'group'; groupKind: 'housemates' };
    }>();
    createSpace.mockReturnValueOnce(response$);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    userState$.next({ status: 'notAuthenticated' });
    const signedOutCard = createCard('housemates') as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
    };
    signedOutCard.spaceName.set('One claimed home');
    signedOutCard.addSpace();
    TestBed.tick();
    const first = createCard('housemates') as unknown as { addSpace(): void };
    const second = createCard('housemates') as unknown as { addSpace(): void };
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    TestBed.tick();

    expect(createSpace).not.toHaveBeenCalled();
    first.addSpace();
    second.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(1);

    response$.next({
      id: 'home-1',
      type: 'group',
      brief: {
        title: 'One claimed home',
        type: 'group',
        groupKind: 'housemates',
      },
    });
    response$.complete();
    expect(sessionStorage.length).toBe(0);
  });

  it('keeps another product form from claiming the scoped draft', () => {
    fixture.componentRef.destroy();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    userState$.next({ status: 'notAuthenticated' });
    const housematesCard = createCard('housemates') as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
    };
    housematesCard.spaceName.set('Scoped home');
    housematesCard.addSpace();
    TestBed.tick();
    const friendsCard = createCard('friends') as unknown as {
      spaceName(): string;
    };
    expect(friendsCard.spaceName()).toBe('');
    expect(createSpace).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(1);
  });

  it('waits for the authenticated owner record after an explicit submit', () => {
    fixture.componentRef.destroy();
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
    } as ISneatUserState);
    const card = createCard() as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
    };
    card.spaceName.set('Owner-ready space');
    card.addSpace();
    TestBed.tick();

    expect(createSpace).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(1);

    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    TestBed.tick();

    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(0);
  });

  it('restores a failed create as a manual retry without duplicating it', () => {
    fixture.componentRef.destroy();
    createSpace.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 400 })),
    );
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    const card = createCard();
    const internal = card as unknown as {
      spaceName: { (): string; set(value: string): void };
      addSpace(): void;
    };
    internal.spaceName.set('Retryable space');
    internal.addSpace();
    TestBed.tick();

    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(navigateToSpace).not.toHaveBeenCalled();
    expect(internal.spaceName()).toBe('Retryable space');
    expect(sessionStorage.length).toBe(1);

    const restored = createCard() as unknown as {
      spaceName: { (): string; set(value: string): void };
      addSpace(): void;
    };
    expect(restored.spaceName()).toBe('Retryable space');
    expect(createSpace).toHaveBeenCalledTimes(1);

    restored.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(2);
    expect(navigateToSpace).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(0);
  });

  it('keeps a lost response uncertain instead of retrying automatically', () => {
    fixture.componentRef.destroy();
    createSpace.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 0 })),
    );
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    const card = createCard() as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
      canDiscardPendingCreation(): boolean;
      discardPendingCreation(): void;
      pendingCreationNotice(): string;
    };
    card.spaceName.set('Lost-response space');
    card.addSpace();
    TestBed.tick();

    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(card.pendingCreationNotice()).toContain('may still be finishing');
    expect(sessionStorage.length).toBe(1);

    card.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);

    expect(card.canDiscardPendingCreation()).toBe(true);
    card.discardPendingCreation();
    expect(sessionStorage.length).toBe(0);
  });

  it('does not retry an uncertain in-flight creation after reconstruction', () => {
    fixture.componentRef.destroy();
    const response$ = new Subject<{
      id: string;
      type: 'group';
      brief: { title: string; type: 'group' };
    }>();
    createSpace.mockReturnValueOnce(response$);
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    const first = createCard() as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
    };
    first.spaceName.set('Uncertain space');
    first.addSpace();
    TestBed.tick();

    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(1);

    const restored = createCard() as unknown as {
      addSpace(): void;
      pendingCreationNotice(): string;
    };
    expect(restored.pendingCreationNotice()).toContain(
      'may still be finishing',
    );
    expect(createSpace).toHaveBeenCalledTimes(1);

    restored.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);

    response$.next({
      id: 'home-1',
      type: 'group',
      brief: { title: 'Uncertain space', type: 'group' },
    });
    response$.complete();
    expect(sessionStorage.length).toBe(0);
  });

  it('enables another card to discard only after the active request settles', () => {
    fixture.componentRef.destroy();
    const response$ = new Subject<{
      id: string;
      type: 'group';
      brief: { title: string; type: 'group' };
    }>();
    createSpace.mockReturnValueOnce(response$);
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    const submitting = createCard() as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
    };
    submitting.spaceName.set('Actively creating space');
    submitting.addSpace();
    TestBed.tick();

    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(sessionStorage.length).toBe(1);

    const restored = createCard() as unknown as {
      addSpace(): void;
      canDiscardPendingCreation(): boolean;
      discardPendingCreation(): void;
      pendingCreationNotice(): string;
    };
    expect(restored.pendingCreationNotice()).toContain(
      'may still be finishing',
    );
    expect(restored.canDiscardPendingCreation()).toBe(false);

    restored.discardPendingCreation();
    restored.addSpace();
    TestBed.tick();

    expect(sessionStorage.length).toBe(1);
    expect(createSpace).toHaveBeenCalledTimes(1);

    response$.error(new HttpErrorResponse({ status: 0 }));
    TestBed.tick();

    expect(restored.canDiscardPendingCreation()).toBe(true);
    expect(sessionStorage.length).toBe(1);
    restored.discardPendingCreation();
    expect(sessionStorage.length).toBe(0);
  });

  it('requires a non-anonymous account before creating the pending space', () => {
    fixture.componentRef.destroy();
    const router = TestBed.inject(Router);
    const navigateToLogin = vi
      .spyOn(router, 'navigate')
      .mockResolvedValue(true);
    userState$.next({
      status: 'authenticated',
      user: { uid: 'anonymous', isAnonymous: true },
    } as ISneatUserState);
    const internal = createCard('housemates') as unknown as {
      spaceName: { set(value: string): void };
      addSpace(): void;
    };
    internal.spaceName.set('Anonymous draft');
    internal.addSpace();
    TestBed.tick();

    expect(createSpace).not.toHaveBeenCalled();
    expect(navigateToLogin).toHaveBeenCalledTimes(1);
  });

  // --- Draft lifecycle (review of sneat-libs#95) ---

  const draftKey = (path = '/', groupKind = 'housemates') =>
    'sneat.pending-space-creation.v1:' +
    encodeURIComponent(`spaces-card:${path}:group:${groupKind}`);

  function seedDraft(fields: Record<string, unknown>): void {
    sessionStorage.setItem(
      draftKey(),
      JSON.stringify({
        request: {
          type: 'group',
          groupKind: 'housemates',
          title: 'Seeded home',
        },
        returnTo: '/',
        status: 'draft',
        createdAt: Date.now(),
        ...fields,
      }),
    );
  }

  type Card = {
    spaceName: { (): string; set(value: string): void };
    addSpace(): void;
    adding(): boolean;
    pendingCreation(): { status: string } | undefined;
  };

  it('forgets a guest draft after ten minutes', () => {
    fixture.componentRef.destroy();
    userState$.next({ status: 'notAuthenticated' });
    seedDraft({ createdAt: Date.now() - 11 * 60 * 1000 });
    const card = createCard('housemates') as unknown as Card;
    expect(card.spaceName()).toBe('');
    expect(sessionStorage.getItem(draftKey())).toBeNull();
  });

  it("drops a signed-in user's draft for another user and on sign-out", () => {
    fixture.componentRef.destroy();
    seedDraft({ ownerUid: 'alice' });
    userState$.next({
      status: 'authenticated',
      user: { uid: 'bob', isAnonymous: false },
      record: { title: 'Bob', spaces: {} },
    } as ISneatUserState);
    const bobCard = createCard('housemates') as unknown as Card;
    TestBed.tick();
    expect(bobCard.spaceName()).toBe('');
    expect(sessionStorage.getItem(draftKey())).toBeNull();

    seedDraft({ ownerUid: 'alice' });
    userState$.next({
      status: 'authenticated',
      user: { uid: 'alice', isAnonymous: false },
      record: { title: 'Alice', spaces: {} },
    } as ISneatUserState);
    const aliceCard = createCard('housemates') as unknown as Card;
    TestBed.tick();
    expect(aliceCard.spaceName()).toBe('Seeded home');
    userState$.next({ status: 'notAuthenticated' });
    TestBed.tick();
    expect(aliceCard.spaceName()).toBe('');
    expect(sessionStorage.getItem(draftKey())).toBeNull();
  });

  it('creates from memory when storage is blocked for a signed-in account', () => {
    fixture.componentRef.destroy();
    const setItem = vi
      .spyOn(sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('storage blocked');
      });
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    const card = createCard('housemates') as unknown as Card;
    card.spaceName.set('No storage home');
    card.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(createSpace.mock.calls[0][0].title).toBe('No storage home');
    expect(setItem).toHaveBeenCalled(); // storage was tried, and refused
    setItem.mockRestore();
  });

  it('does not re-send an uncertain request when storage is blocked', () => {
    fixture.componentRef.destroy();
    const setItem = vi
      .spyOn(sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('storage blocked');
      });
    createSpace.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 0 })),
    );
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces: {} },
    } as ISneatUserState);
    const card = createCard('housemates') as unknown as Card & {
      discardPendingCreation(): void;
    };
    card.spaceName.set('Uncertain home');
    card.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);
    expect(card.pendingCreation()?.status).toBe('submitting');

    card.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(1);

    // After an explicit "Start over", a same-title retry keeps the request ID.
    const firstID = createSpace.mock.calls[0][0].requestID;
    card.discardPendingCreation();
    card.spaceName.set('Uncertain home');
    card.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledTimes(2);
    expect(createSpace.mock.calls[1][0].requestID).toBe(firstID);
    setItem.mockRestore();
  });

  it('tells a guest when the draft cannot be saved, and does not leave', () => {
    fixture.componentRef.destroy();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    const setItem = vi
      .spyOn(sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('storage blocked');
      });
    userState$.next({ status: 'notAuthenticated' });
    const card = createCard('housemates') as unknown as Card;
    card.spaceName.set('Guest home');
    card.addSpace();
    TestBed.tick();
    expect(navigate).not.toHaveBeenCalled();
    expect(TestBed.inject(ToastController).create).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          'We could not save your space name before sign-in. Please try again.',
      }),
    );
    setItem.mockRestore();
  });

  it('returns to the page path without its query or fragment', async () => {
    fixture.componentRef.destroy();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/spaces?code=abc#top');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    userState$.next({ status: 'notAuthenticated' });
    const card = createCard('housemates') as unknown as Card;
    card.spaceName.set('Path home');
    card.addSpace();
    TestBed.tick();
    expect(navigate).toHaveBeenCalledWith(
      ['login'],
      expect.objectContaining({ fragment: '/spaces' }),
    );
    expect(sessionStorage.getItem(draftKey('/spaces'))).toContain('Path home');
  });

  it('clears an uncertain request once its Space appears', () => {
    fixture.componentRef.destroy();
    seedDraft({
      status: 'submitting',
      title: undefined,
      request: { type: 'group', groupKind: 'housemates', title: 'Landed home' },
    });
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: {
        title: 'Owner',
        spaces: {
          landed: {
            title: 'Landed home',
            type: 'group',
            groupKind: 'housemates',
          },
        },
      },
    } as unknown as ISneatUserState);
    const card = createCard('housemates') as unknown as Card;
    TestBed.tick();
    expect(card.pendingCreation()).toBeUndefined();
    expect(sessionStorage.getItem(draftKey())).toBeNull();
  });

  it('reports an account record that failed to load', () => {
    fixture.componentRef.destroy();
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      userRecordStatus: 'failed',
    } as ISneatUserState);
    const card = createCard('housemates') as unknown as Card;
    card.spaceName.set('Failed home');
    card.addSpace();
    TestBed.tick();
    expect(createSpace).not.toHaveBeenCalled();
    expect(card.adding()).toBe(false);
    expect(TestBed.inject(ToastController).create).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'We could not load your account. Please try again.',
      }),
    );
  });

  // --- Archived spaces ---

  const home = (title: string, status?: 'active' | 'archived') => ({
    title,
    type: 'group',
    groupKind: 'housemates',
    roles: ['owner'],
    userContactID: 'u1',
    ...(status ? { status } : {}),
  });

  function signInWith(spaces: Record<string, unknown>): void {
    userState$.next({
      status: 'authenticated',
      user: { uid: 'owner', isAnonymous: false },
      record: { title: 'Owner', spaces },
    } as unknown as ISneatUserState);
  }

  type ArchiveCard = Card & {
    showAdd(): boolean;
    spaces(): { id: string }[] | undefined;
    archivedSpaceContexts(): { id: string; brief: { status?: string } }[];
  };

  it('keeps archived spaces apart from the list, with the same filters', () => {
    fixture.componentRef.destroy();
    signInWith({
      legacy: home('A legacy'),
      active: home('B active', 'active'),
      old: home('Old', 'archived'),
      oldFriends: { ...home('Old friends', 'archived'), groupKind: 'friends' },
      oldChild: { ...home('Child', 'archived'), parentSpaceID: 'committedme' },
    });
    const card = createCard('housemates') as unknown as ArchiveCard;
    expect(card.spaces()?.map(({ id }) => id)).toEqual(['legacy', 'active']);
    expect(card.archivedSpaceContexts()).toEqual([
      expect.objectContaining({
        id: 'old',
        brief: expect.objectContaining({ status: 'archived' }),
      }),
    ]);
    expect(card.showAdd()).toBe(false);
  });

  it('opens the add form when every space is archived', () => {
    fixture.componentRef.destroy();
    signInWith({ old: home('Old', 'archived') });
    const card = createCard('housemates') as unknown as ArchiveCard;
    expect(card.showAdd()).toBe(true);
  });

  it('lets the name of an archived space, but not of an active one, be used again', () => {
    fixture.componentRef.destroy();
    signInWith({ old: home('Old', 'archived'), now: home('Now') });
    const card = createCard('housemates') as unknown as ArchiveCard;
    card.spaceName.set('Now');
    card.addSpace();
    TestBed.tick();
    expect(createSpace).not.toHaveBeenCalled();
    card.spaceName.set('Old');
    card.addSpace();
    TestBed.tick();
    expect(createSpace).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Old' }),
    );
  });

  // Creates "Home" with a lost response and presses "Start over".
  function startOverAfterLostResponse() {
    fixture.componentRef.destroy();
    signInWith({});
    createSpace.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 0 })),
    );
    const card = createCard('housemates') as unknown as ArchiveCard & {
      discardPendingCreation(): void;
    };
    const create = () => {
      card.spaceName.set('Home');
      card.addSpace();
      TestBed.tick();
      return createSpace.mock.lastCall?.[0].requestID as string;
    };
    const firstID = create();
    card.discardPendingCreation();
    return { create, firstID };
  }

  it.each(['Home', 'Renamed home'])(
    'sends a new request ID after a successful retry, with that space archived as "%s"',
    (archivedTitle) => {
      const { create, firstID } = startOverAfterLostResponse();
      expect(create()).toBe(firstID); // the retry, which succeeds
      signInWith({ s1: home(archivedTitle, 'archived') });
      TestBed.tick();
      expect(create()).not.toBe(firstID);
      expect(createSpace).toHaveBeenCalledTimes(3);
    },
  );

  it('sends a new request ID when the uncertain request created a since archived space', () => {
    const { create, firstID } = startOverAfterLostResponse();
    signInWith({ s1: home('Home', 'archived') });
    TestBed.tick();
    expect(create()).not.toBe(firstID);
    expect(createSpace).toHaveBeenCalledTimes(2);
  });

  it('does not take an archived space for the result of an uncertain request', () => {
    fixture.componentRef.destroy();
    seedDraft({ status: 'submitting' });
    signInWith({ old: home('Seeded home', 'archived') });
    const card = createCard('housemates') as unknown as ArchiveCard;
    TestBed.tick();
    expect(card.pendingCreation()?.status).toBe('submitting');

    signInWith({
      old: home('Seeded home', 'archived'),
      landed: home('Seeded home', 'active'),
    });
    TestBed.tick();
    expect(card.pendingCreation()).toBeUndefined();
  });

  describe('rendered', () => {
    function render(canAdd = true): HTMLElement {
      fixture.componentRef.destroy();
      const f = TestBed.createComponent(SpacesCardComponent);
      f.componentInstance.spaceType = 'group';
      f.componentInstance.groupKind = 'housemates';
      f.componentInstance.canAdd = canAdd;
      f.componentInstance.ngOnInit();
      f.detectChanges();
      TestBed.tick();
      f.detectChanges();
      return f.nativeElement as HTMLElement;
    }
    // True when some button's markup contains the label (Ionic elements
    // report an empty textContent under jsdom).
    const hasButton = (el: HTMLElement, label: string) =>
      Array.from(el.querySelectorAll('ion-button')).some((b) =>
        b.innerHTML.includes(label),
      );

    it('opens the form for a guest and says sign-in comes at Create', () => {
      userState$.next({ status: 'notAuthenticated' });
      const el = render();
      expect(el.innerHTML).toContain(
        'You will sign in when you create the space.',
      );
      expect(el.querySelector('ion-input')).not.toBeNull();
    });

    it('offers no form to a guest when adding is off', () => {
      userState$.next({ status: 'notAuthenticated' });
      const el = render(false);
      expect(el.innerHTML).toContain('Sign in to see your spaces.');
      expect(el.querySelector('ion-input')).toBeNull();
    });

    it('lets a restored draft be discarded', () => {
      userState$.next({ status: 'notAuthenticated' });
      seedDraft({});
      const el = render();
      expect(el.innerHTML).toContain(
        'Your space name is ready. Select Create to finish.',
      );
      expect(hasButton(el, 'Discard')).toBe(true);
    });

    it('offers Start over for an uncertain request', () => {
      userState$.next({ status: 'notAuthenticated' });
      seedDraft({ status: 'submitting' });
      const el = render();
      expect(el.innerHTML).toContain('may still be finishing');
      expect(hasButton(el, 'Start over')).toBe(true);
    });

    it('shows no Archived row without archived spaces', () => {
      signInWith({ now: home('Now') });
      expect(render().querySelector('ion-accordion')).toBeNull();
    });

    it('lists archived spaces, with links, in a collapsed Archived row', () => {
      signInWith({
        now: home('Now'),
        old1: home('Old 1', 'archived'),
        old2: home('Old 2', 'archived'),
      });
      const el = render();
      const group = el.querySelector('ion-accordion-group') as HTMLElement & {
        value?: string;
      };
      expect(group.value).toBeUndefined();
      expect(
        group.querySelector('ion-item[slot="header"]')?.innerHTML,
      ).toContain('Archived (2)');
      const rows = (parent: Element | null) =>
        Array.from(
          parent?.querySelectorAll('sneat-spaces-list ion-item') ?? [],
        );
      const archived = rows(group.querySelector('[slot="content"]'));
      expect(archived.map((row) => row.innerHTML)).toEqual([
        expect.stringContaining('Old 1'),
        expect.stringContaining('Old 2'),
      ]);
      // The normal list holds the rest, and no card is nested in the card.
      expect(rows(el.querySelector('ion-list'))).toHaveLength(1);
      expect(el.querySelectorAll('ion-card')).toHaveLength(1);

      const navigateByUrl = vi
        .spyOn(TestBed.inject(Router), 'navigateByUrl')
        .mockResolvedValue(true);
      (archived[0] as HTMLElement).click();
      expect(String(navigateByUrl.mock.calls[0][0])).toBe('/space/group/old1');
      expect(navigateToSpace).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'old1', type: 'group' }),
      );
    });
  });
});

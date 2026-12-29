import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Input,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import {
  IonAccordion,
  IonAccordionGroup,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonCardTitle,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonSkeletonText,
  IonSpinner,
  ToastController,
} from '@ionic/angular';
import {
  AnalyticsService,
  GroupKind,
  IAnalyticsService,
  IIdAndBrief,
  isGroupKind,
  isSpaceArchived,
  SpaceType,
} from '@sneat/core';
import { IUserSpaceBrief } from '@sneat/auth-models';
import { ErrorLogger, IErrorLogger } from '@sneat/core';
import { ICreateSpaceRequest, ISpaceContext } from '@sneat/space-models';
import { SpaceNavService, SpaceService } from '@sneat/space-services';
import {
  AuthStatuses,
  isSneatAccountReady,
  SneatAuthStateService,
  SneatUserService,
} from '@sneat/auth-core';
import { SpacesListComponent } from '../spaces-list';
import {
  EXCLUDED_PARENT_SPACE_IDS,
  isSpaceVisibleForParentFilter,
} from '../space-visibility-filter';

const pendingSpaceCreationStorageKeyPrefix = 'sneat.pending-space-creation.v1:';
/** A guest's typed name is kept only for a sign-in round trip. */
const draftTtlMs = 10 * 60 * 1000;
/** A possibly committed request is remembered for a day, then forgotten. */
const submittingTtlMs = 24 * 60 * 60 * 1000;
const activePendingSpaceCreationClaims = signal<ReadonlyMap<string, symbol>>(
  new Map(),
);

interface PendingSpaceCreation {
  readonly request: ICreateSpaceRequest;
  /** The page path (no query or fragment) the draft belongs to. */
  readonly returnTo: string;
  readonly status: 'draft' | 'submitting';
  /** When the draft was saved (ms since epoch); drafts expire. */
  readonly createdAt: number;
  /** The signed-in user the draft belongs to; unset for a guest draft. */
  readonly ownerUid?: string;
}

/** The path of a router URL, without its query or fragment. */
function returnPath(url: string): string {
  return url.split(/[?#]/)[0] || '/';
}

function newRequestID(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

function pendingSpaceCreationStorageKey(
  returnTo: string,
  type: SpaceType,
  groupKind: GroupKind | undefined,
): string {
  return `${pendingSpaceCreationStorageKeyPrefix}${encodeURIComponent(
    `spaces-card:${returnTo}:${type}:${groupKind ?? ''}`,
  )}`;
}

function isExpired(
  pending: Pick<PendingSpaceCreation, 'status' | 'createdAt'>,
  now: number,
): boolean {
  const ttl = pending.status === 'draft' ? draftTtlMs : submittingTtlMs;
  return !(pending.createdAt <= now && now - pending.createdAt < ttl);
}

function readPendingSpaceCreation(
  returnTo: string,
  expectedType: SpaceType,
  expectedGroupKind: GroupKind | undefined,
  now = Date.now(),
): PendingSpaceCreation | undefined {
  const storageKey = pendingSpaceCreationStorageKey(
    returnTo,
    expectedType,
    expectedGroupKind,
  );
  try {
    const value = sessionStorage.getItem(storageKey);
    if (!value) {
      return undefined;
    }
    const parsed = JSON.parse(value) as {
      request?: {
        type?: unknown;
        groupKind?: unknown;
        title?: unknown;
        requestID?: unknown;
      };
      returnTo?: unknown;
      status?: unknown;
      createdAt?: unknown;
      ownerUid?: unknown;
    };
    const type = parsed.request?.type;
    const title = parsed.request?.title;
    const groupKind = parsed.request?.groupKind;
    const requestID = parsed.request?.requestID;
    const status = parsed.status;
    const createdAt = parsed.createdAt;
    if (
      type !== expectedType ||
      typeof title !== 'string' ||
      !title.trim() ||
      (groupKind !== undefined && !isGroupKind(groupKind)) ||
      (requestID !== undefined && typeof requestID !== 'string') ||
      parsed.returnTo !== returnTo ||
      groupKind !== expectedGroupKind ||
      (status !== 'draft' && status !== 'submitting') ||
      typeof createdAt !== 'number' ||
      (parsed.ownerUid !== undefined && typeof parsed.ownerUid !== 'string')
    ) {
      return undefined;
    }
    if (isExpired({ status, createdAt }, now)) {
      sessionStorage.removeItem(storageKey);
      return undefined;
    }
    return {
      request: {
        type: expectedType,
        title,
        ...(groupKind ? { groupKind } : {}),
        ...(requestID ? { requestID } : {}),
      },
      returnTo,
      status,
      createdAt,
      ...(parsed.ownerUid ? { ownerUid: parsed.ownerUid as string } : {}),
    };
  } catch {
    return undefined;
  }
}

function writePendingSpaceCreation(pending: PendingSpaceCreation): boolean {
  try {
    sessionStorage.setItem(
      pendingSpaceCreationStorageKey(
        pending.returnTo,
        pending.request.type,
        pending.request.groupKind,
      ),
      JSON.stringify(pending),
    );
    return true;
  } catch {
    return false;
  }
}

function samePendingSpaceRequest(
  left: PendingSpaceCreation,
  right: PendingSpaceCreation,
): boolean {
  return (
    left.returnTo === right.returnTo &&
    left.request.type === right.request.type &&
    left.request.title === right.request.title &&
    left.request.groupKind === right.request.groupKind
  );
}

/**
 * Adapts a user's space to the shape SpacesListComponent renders, so the card
 * reuses that component (icon + title decode + navigation) instead of
 * duplicating the row markup.
 */
function toSpaceContext({
  id,
  brief,
}: IIdAndBrief<IUserSpaceBrief>): ISpaceContext {
  return {
    id,
    type: brief.type,
    brief: {
      title: brief.title,
      type: brief.type,
      groupKind: brief.groupKind,
      ...(brief.parentSpaceID ? { parentSpaceID: brief.parentSpaceID } : {}),
      ...(brief.status ? { status: brief.status } : {}),
      roles: brief.roles,
    },
  };
}

type PendingClaim =
  { readonly claimed: PendingSpaceCreation } | { readonly busy: true };

/**
 * Claims a draft for creation by a signed-in, ready account. Storage is
 * best-effort here: when the stored draft cannot be read or the claim cannot
 * be written (storage blocked or full), the in-memory claim still guards this
 * page. It is busy when another card holds the claim, or the stored record is
 * a different or already submitting request.
 */
function claimPendingSpaceCreation(
  pending: PendingSpaceCreation,
  owner: symbol,
  ownerUid: string,
): PendingClaim {
  const storageKey = pendingSpaceCreationStorageKey(
    pending.returnTo,
    pending.request.type,
    pending.request.groupKind,
  );
  if (activePendingSpaceCreationClaims().has(storageKey)) {
    return { busy: true };
  }
  const stored = readPendingSpaceCreation(
    pending.returnTo,
    pending.request.type,
    pending.request.groupKind,
  );
  if (
    stored &&
    (stored.status !== 'draft' || !samePendingSpaceRequest(stored, pending))
  ) {
    return { busy: true };
  }
  const claimed: PendingSpaceCreation = {
    ...(stored ?? pending),
    request: { ...pending.request, ...(stored?.request ?? {}) },
    status: 'submitting',
    createdAt: Date.now(),
    ownerUid,
  };
  writePendingSpaceCreation(claimed);
  activePendingSpaceCreationClaims.update((claims) => {
    const updated = new Map(claims);
    updated.set(storageKey, owner);
    return updated;
  });
  return { claimed };
}

function hasActivePendingSpaceCreationClaim(
  pending: PendingSpaceCreation,
): boolean {
  return activePendingSpaceCreationClaims().has(
    pendingSpaceCreationStorageKey(
      pending.returnTo,
      pending.request.type,
      pending.request.groupKind,
    ),
  );
}

function releasePendingSpaceCreationClaim(
  pending: PendingSpaceCreation,
  owner: symbol,
): void {
  const storageKey = pendingSpaceCreationStorageKey(
    pending.returnTo,
    pending.request.type,
    pending.request.groupKind,
  );
  if (activePendingSpaceCreationClaims().get(storageKey) === owner) {
    activePendingSpaceCreationClaims.update((claims) => {
      const updated = new Map(claims);
      updated.delete(storageKey);
      return updated;
    });
  }
}

function removePendingSpaceCreation(
  pending: PendingSpaceCreation,
  requiredStatus?: PendingSpaceCreation['status'],
): void {
  try {
    const stored = readPendingSpaceCreation(
      pending.returnTo,
      pending.request.type,
      pending.request.groupKind,
    );
    if (
      stored &&
      (!requiredStatus || stored.status === requiredStatus) &&
      samePendingSpaceRequest(stored, pending)
    ) {
      sessionStorage.removeItem(
        pendingSpaceCreationStorageKey(
          pending.returnTo,
          pending.request.type,
          pending.request.groupKind,
        ),
      );
    }
  } catch {
    // The created Space is authoritative even when storage cleanup is denied.
  }
}

function isKnownCreateRejection(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    [400, 401, 403, 404, 422].includes(error.status)
  );
}

// Signal-based + OnPush so the card repaints reactively when the user record
// loads, instead of mutating fields inside an rxjs subscription and relying on
// Zone change detection. The previous version stayed stuck on "Authenticating..."
// when the Firestore onSnapshot update landed outside the Angular zone (the
// record loaded but the view never repainted). toSignal()/computed() repaint
// correctly under zone.js too — this is not a zoneless change.
@Component({
  selector: 'sneat-spaces-card',
  templateUrl: './spaces-card.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    IonAccordion,
    IonAccordionGroup,
    IonInput,
    IonCard,
    IonItem,
    IonLabel,
    IonCardTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonList,
    IonSpinner,
    IonSkeletonText,
    IonCardContent,
    SpacesListComponent,
  ],
})
export class SpacesCardComponent implements OnInit {
  /** Card heading — a product names its spaces ("Clubs", "Schools"). */
  @Input() title = 'Spaces';

  /**
   * When set, only spaces of this type are listed. A Sneat account holds
   * spaces from every product (family, work, clubs...), and a product home
   * that lists them all reads as a generic space browser rather than the
   * product — sneat.club wants exactly the `club` spaces.
   */
  @Input() spaceType?: SpaceType;

  /** Narrows group spaces and tags new groups with a product-specific purpose. */
  @Input() groupKind?: GroupKind;

  /** When set, lists only child Spaces of this parent Space (e.g. `committedme`). */
  @Input() parentSpaceID?: string;

  /** Overrides the default excluded parent Space IDs (defaults to `EXCLUDED_PARENT_SPACE_IDS`). */
  @Input() excludedParentSpaceIDs?: readonly string[];

  private readonly defaultExcludedParentSpaceIDs = inject(
    EXCLUDED_PARENT_SPACE_IDS,
  );

  /**
   * Whether the card offers its quick-add form. A product whose spaces are
   * created by a registration flow (decision 0006) passes false and offers
   * its own "Register ..." call to action instead.
   */
  @Input() canAdd = true;

  private readonly errorLogger = inject<IErrorLogger>(ErrorLogger);
  private readonly navService = inject(SpaceNavService);
  private readonly router = inject(Router);
  private readonly userService = inject(SneatUserService);
  private readonly authStateService = inject(SneatAuthStateService);
  private readonly spaceService = inject(SpaceService);
  private readonly analyticsService =
    inject<IAnalyticsService>(AnalyticsService);
  private readonly toastController = inject(ToastController);

  private readonly addSpaceInput = viewChild<IonInput>('addSpaceInput');

  private readonly userState = toSignal(this.userService.userState);
  private readonly authState = toSignal(this.authStateService.authState);
  /** The shared readiness gate: a permanent identity with its record ready. */
  private readonly accountReady = computed(() =>
    isSneatAccountReady(this.authState(), this.userState()),
  );
  protected readonly pendingCreation = signal<PendingSpaceCreation | undefined>(
    undefined,
  );
  private creationStarted = false;
  private readonly creationClaimOwner = Symbol('space-creation-claim-owner');
  private loginNavigationStarted = false;
  private submittedHere = false;

  // The user's spaces this card is about, archived ones included.
  // undefined => user record not loaded yet (render the loading row).
  private readonly allSpaces = computed<
    IIdAndBrief<IUserSpaceBrief>[] | undefined
  >(() => {
    const record = this.userState()?.record;
    if (!record) {
      return undefined;
    }
    const filterOptions = {
      parentSpaceID: this.parentSpaceID,
      excludedParentSpaceIDs:
        this.excludedParentSpaceIDs ?? this.defaultExcludedParentSpaceIDs,
    };
    return Object.entries(record.spaces ?? {})
      .map(([id, brief]) => ({ id, brief }))
      .filter(
        ({ brief }) =>
          (!this.spaceType || brief.type === this.spaceType) &&
          (!this.groupKind || brief.groupKind === this.groupKind) &&
          isSpaceVisibleForParentFilter(brief.parentSpaceID, filterOptions),
      )
      .sort((a, b) => (a.brief.title > b.brief.title ? 1 : -1));
  });

  // An archived space counts as gone for everything but the "Archived" row:
  // with no other space the add form opens, its name can be used again, and it
  // does not settle a pending creation request of the same name.
  protected readonly spaces = computed(() =>
    this.allSpaces()?.filter(({ brief }) => !isSpaceArchived(brief)),
  );

  protected readonly spaceContexts = computed<ISpaceContext[] | undefined>(() =>
    this.spaces()?.map(toSpaceContext),
  );

  protected readonly archivedSpaceContexts = computed<ISpaceContext[]>(() =>
    (this.allSpaces() ?? [])
      .filter(({ brief }) => isSpaceArchived(brief))
      .map(toSpaceContext),
  );

  protected get currentUserID(): string {
    return this.userService.currentUserID ?? '';
  }

  protected readonly loadingState = computed(() =>
    this.userState()?.status === 'authenticated' ? 'Loading' : 'Authenticating',
  );
  protected readonly signedOut = computed(
    () => this.userState()?.status === AuthStatuses.notAuthenticated,
  );

  protected readonly showAdd = signal(false);
  protected readonly spaceName = signal('');
  protected readonly adding = signal(false);
  protected readonly newSpaceNamePlaceholder = 'New space name';
  protected readonly addSpaceHelp =
    'Enter a space name and click "Create" to add it.';
  protected readonly pendingCreationNotice = computed(() => {
    const pending = this.pendingCreation();
    if (!pending) {
      return '';
    }
    return pending.status === 'submitting'
      ? 'A previous creation request may still be finishing. Check your spaces before retrying.'
      : 'Your space name is ready. Select Create to finish.';
  });
  protected readonly discardPendingCreationLabel = computed(() =>
    this.pendingCreation()?.status === 'submitting' ? 'Start over' : 'Discard',
  );
  protected readonly canDiscardPendingCreation = computed(() => {
    const pending = this.pendingCreation();
    return !!pending && !hasActivePendingSpaceCreationClaim(pending);
  });

  public constructor() {
    // Auto-open the "add space" form once we know the user has no spaces —
    // unless adding is disabled (a registration-flow product supplies its own
    // call to action).
    effect(() => {
      const spaces = this.spaces();
      if (spaces && spaces.length === 0 && this.canAdd) {
        this.startAddingSpace();
      }
    });
    // A guest has no spaces list, so open the form for them too.
    effect(() => {
      if (this.signedOut() && this.canAdd && !this.showAdd()) {
        this.startAddingSpace();
      }
    });
    effect(() => {
      this.accountReady(); // re-run when the account becomes ready
      this.continuePendingCreation(this.pendingCreation());
    });
    // A draft saved by a signed-in user belongs to that user: drop it on
    // sign-out or when another user is signed in.
    effect(() => {
      const pending = this.pendingCreation();
      const userState = this.userState();
      if (!pending?.ownerUid || !userState) {
        return;
      }
      const uid = userState.user?.uid;
      if (
        userState.status === AuthStatuses.notAuthenticated ||
        (!!uid && uid !== pending.ownerUid)
      ) {
        this.forgetPendingCreation(pending);
      }
    });
    // A possibly committed request resolves itself once its Space appears.
    effect(() => {
      const pending = this.pendingCreation();
      const spaces = this.spaces();
      if (
        pending?.status === 'submitting' &&
        !this.creationStarted &&
        !hasActivePendingSpaceCreationClaim(pending) &&
        spaces?.some((s) => s.brief.title === pending.request.title)
      ) {
        this.forgetPendingCreation(pending);
      }
    });
  }

  // The unfiltered card creates top-level groups. Teams require a parent
  // and a different endpoint. Keep the listing filter optional.
  private get creationType(): SpaceType {
    return this.spaceType ?? (this.parentSpaceID ? 'team' : 'group');
  }

  public ngOnInit(): void {
    this.pendingCreation.set(
      readPendingSpaceCreation(
        returnPath(this.router.url),
        this.creationType,
        this.groupKind,
      ),
    );
  }

  private forgetPendingCreation(pending: PendingSpaceCreation): void {
    if (hasActivePendingSpaceCreationClaim(pending)) {
      return;
    }
    removePendingSpaceCreation(pending);
    this.pendingCreation.set(undefined);
    this.spaceName.set('');
  }

  private navigateToSpace(space: ISpaceContext): void {
    this.navService
      .navigateToSpace(space, 'forward')
      .catch(this.errorLogger.logError);
  }

  protected addSpace(): void {
    if (this.adding() || this.creationStarted) {
      return;
    }
    this.analyticsService.logEvent('addSpace');
    const title = this.spaceName().trim();
    if (!title) {
      this.presentToast('Space name is required', 'tertiary');
      return;
    }
    if (this.spaces()?.find((t) => t.brief.title === title)) {
      this.presentToast(
        'You already have a space with the same name',
        'danger',
      );
      return;
    }
    const returnTo = returnPath(this.router.url);
    const restored = this.pendingCreation();
    if (restored?.status === 'submitting') {
      // Also when storage is blocked: the in-memory state is authoritative.
      this.presentToast(
        'A space creation request may still be finishing. Check your spaces before retrying.',
        'warning',
      );
      return;
    }
    // A retry of the same title keeps its request ID (also after "Start
    // over"), so the server can recognise a repeat of the same submission. Not
    // when an archived space has that name: the earlier request may have created
    // it, and the server would answer with it instead of a new space.
    const nameIsArchived = this.archivedSpaceContexts().some(
      (s) => s.brief?.title === title,
    );
    const previous = restored ?? this.lastUncertainRequest;
    const requestID =
      !nameIsArchived &&
      previous?.request.title === title &&
      previous.request.requestID
        ? previous.request.requestID
        : newRequestID();
    const request: ICreateSpaceRequest = {
      type: this.creationType,
      groupKind: this.groupKind,
      title,
      requestID,
    };
    const existing = readPendingSpaceCreation(
      returnTo,
      request.type,
      request.groupKind,
    );
    if (existing?.status === 'submitting') {
      this.presentToast(
        'A space creation request may still be finishing. Check your spaces before retrying.',
        'warning',
      );
      return;
    }
    const ready = this.accountReady();
    const user = this.userState()?.user;
    const pending: PendingSpaceCreation = {
      request,
      returnTo,
      status: 'draft',
      createdAt: Date.now(),
      ...(user?.uid && !user.isAnonymous ? { ownerUid: user.uid } : {}),
    };
    // Storage is needed only to carry a guest's draft through sign-in; a
    // signed-in, ready account creates from memory when storage is blocked.
    if (!writePendingSpaceCreation(pending) && !ready) {
      this.presentToast(
        'We could not save your space name before sign-in. Please try again.',
        'danger',
      );
      return;
    }
    this.submittedHere = true;
    this.adding.set(true);
    this.pendingCreation.set(pending);
    this.continuePendingCreation(pending);
  }

  private continuePendingCreation(
    pending: PendingSpaceCreation | undefined,
  ): void {
    if (!pending) {
      return;
    }
    // Restore the saved name, but never over what the user is typing.
    if (!this.spaceName()) {
      this.spaceName.set(pending.request.title ?? '');
    }
    if (this.canAdd) {
      this.showAdd.set(true);
    }
    if (!this.submittedHere) {
      return;
    }

    const userState = this.userState();
    if (!userState || userState.status === AuthStatuses.authenticating) {
      return;
    }
    if (
      userState.status !== AuthStatuses.authenticated ||
      userState.user?.isAnonymous
    ) {
      this.navigateToLogin(pending.returnTo);
      return;
    }
    if (this.creationStarted) {
      return;
    }
    if (!this.accountReady()) {
      if (userState.userRecordStatus === 'failed') {
        this.submittedHere = false;
        this.adding.set(false);
        this.presentToast(
          'We could not load your account. Please try again.',
          'danger',
        );
      }
      return;
    }
    const uid = userState.user?.uid ?? '';
    const claim = claimPendingSpaceCreation(
      pending,
      this.creationClaimOwner,
      uid,
    );
    if (!('claimed' in claim)) {
      this.submittedHere = false;
      this.adding.set(false);
      this.presentToast(
        'We could not reserve this space request. Please check the form and try again.',
        'danger',
      );
      return;
    }
    this.creationStarted = true;
    this.pendingCreation.set(claim.claimed);
    this.createSpace(claim.claimed);
  }

  private navigateToLogin(returnTo: string): void {
    if (this.loginNavigationStarted) {
      return;
    }
    this.loginNavigationStarted = true;
    this.submittedHere = false;
    this.router
      .navigate(['login'], {
        fragment: returnTo,
        queryParams: {
          reason: 'Sign in to create this space',
          reasonDetail:
            'Your space name will be waiting when you return in this tab. A sign-in link opened elsewhere starts without it.',
        },
      })
      .then((navigated) => {
        if (navigated) {
          this.loginNavigationStarted = false;
          this.adding.set(false);
        } else {
          this.restoreAfterLoginNavigationFailure();
        }
      })
      .catch((err) => {
        this.errorLogger.logError(err, 'Failed to open sign-in for new space');
        this.restoreAfterLoginNavigationFailure();
      });
  }

  private restoreAfterLoginNavigationFailure(): void {
    this.loginNavigationStarted = false;
    this.adding.set(false);
    this.presentToast('We could not open sign-in. Please try again.', 'danger');
  }

  private createSpace(pending: PendingSpaceCreation): void {
    this.spaceService.createSpace(pending.request).subscribe({
      next: (space) => {
        releasePendingSpaceCreationClaim(pending, this.creationClaimOwner);
        this.creationStarted = false;
        this.submittedHere = false;
        this.lastUncertainRequest = undefined;
        this.analyticsService.logEvent('spaceCreated', { space: space.id });
        removePendingSpaceCreation(pending, 'submitting');
        this.adding.set(false);
        this.spaceName.set('');
        this.pendingCreation.set(undefined);
        // The user record updates via Firestore, which recomputes `spaces`.
        this.navigateToSpace(space);
      },
      error: (err) => {
        releasePendingSpaceCreationClaim(pending, this.creationClaimOwner);
        this.errorLogger.logError(err, 'Failed to create new space record');
        this.creationStarted = false;
        this.submittedHere = false;
        const persisted: PendingSpaceCreation = {
          ...pending,
          status: isKnownCreateRejection(err) ? 'draft' : 'submitting',
        };
        if (!writePendingSpaceCreation(persisted)) {
          this.presentToast(
            'We could not save this request. Check your spaces before creating it again.',
            'danger',
          );
        }
        this.pendingCreation.set(persisted);
        this.adding.set(false);
      },
    });
  }

  private presentToast(message: string, color: string): void {
    this.toastController
      .create({
        position: 'middle',
        message,
        color,
        duration: 5000,
        keyboardClose: true,
        buttons: [{ role: 'cancel', text: 'OK' }],
      })
      .then((toast) =>
        toast
          .present()
          .catch((err) =>
            this.errorLogger.logError(err, 'Failed to present toast'),
          ),
      )
      .catch((err) => this.errorLogger.logError(err, 'Failed to create toast'));
  }

  public startAddingSpace(): void {
    this.showAdd.set(true);
    setTimeout(() => {
      const input = this.addSpaceInput();
      if (!input) {
        return;
      }
      input
        .setFocus()
        .catch((err) =>
          this.errorLogger.logError(
            err,
            'Failed to set focus to addSpaceInput',
          ),
        );
    }, 200);
  }

  /** The last uncertain request, kept so a same-title retry reuses its ID. */
  private lastUncertainRequest?: PendingSpaceCreation;

  protected discardPendingCreation(): void {
    if (this.creationStarted) {
      return;
    }
    const pending = this.pendingCreation();
    if (pending && hasActivePendingSpaceCreationClaim(pending)) {
      return;
    }
    if (pending) {
      if (pending.status === 'submitting') {
        this.lastUncertainRequest = pending;
      }
      removePendingSpaceCreation(pending);
    }
    this.pendingCreation.set(undefined);
    this.spaceName.set('');
    this.adding.set(false);
  }

  protected cancelAdd(): void {
    this.showAdd.set(false);
  }
}

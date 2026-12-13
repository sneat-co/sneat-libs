import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  InjectionToken,
  Injector,
  OnDestroy,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonCard } from '@ionic/angular/ion-card';
import { IonCardContent } from '@ionic/angular/ion-card-content';
import { IonCardHeader } from '@ionic/angular/ion-card-header';
import { IonCardTitle } from '@ionic/angular/ion-card-title';
import { IonItem } from '@ionic/angular/ion-item';
import { IonItemDivider } from '@ionic/angular/ion-item-divider';
import { IonLabel } from '@ionic/angular/ion-label';
import { IonList } from '@ionic/angular/ion-list';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';

export interface ManagedSubscription {
  accountId: string;
  planId: string;
  label: string;
  period: 'month' | 'year';
  kind: 'personal' | 'organisation';
  spaceID?: string;
  spaceTitle: string;
  status: string;
  paidThroughUTC: string;
  scheduledEndUTC: string;
  firstPaidUTC: string;
  currency?: string;
  regularMinor: number;
  renewalMinor: number;
  discountPercent: number;
  priceConfirmed: boolean;
  launchDiscount: boolean;
  bindingRevision: number;
  canCancel: boolean;
  canTransfer: boolean;
  sessionId?: string;
  cancellationOutcome?: SubscriptionCancellationProgress;
}

export interface SubscriptionCancellationProgress {
  /** Closed means terminal without a verified schedule. */
  kind: 'unconfirmed' | 'closed';
  /** A buyer-facing description of the reported outcome. */
  message: string;
}

export type SubscriptionCancellationOutcome =
  SubscriptionCancellationProgress | { kind: 'refused'; message: string };

export interface SubscriptionSettingsPort {
  observeIdentity(callback: (id: string | null) => void): () => void;
  load(
    mode: 'live' | 'test',
    after: string,
  ): Promise<{ items: ManagedSubscription[]; next?: string }>;
  read(mode: 'live' | 'test', id: string): Promise<ManagedSubscription>;
  cancel(mode: 'live' | 'test', id: string): Promise<ManagedSubscription>;
  /** Classifies known errors. Refused means the request was never dispatched. */
  cancellationOutcome?(
    error: unknown,
  ): SubscriptionCancellationOutcome | undefined;
  transfer(
    mode: 'live' | 'test',
    item: ManagedSubscription,
    target: string,
    requestId: string,
  ): Promise<void>;
  spaces(): { id: string; title: string }[];
  resume(
    mode: 'live' | 'test',
    item: ManagedSubscription,
  ): { path: string; query: Record<string, string> } | undefined;
  message(error: unknown): string;
}
export const SUBSCRIPTION_SETTINGS =
  new InjectionToken<SubscriptionSettingsPort>('SubscriptionSettings');

type CancellationState =
  | { phase: 'idle' | 'confirming' | 'submitting' }
  | { phase: 'unconfirmed'; outcome?: SubscriptionCancellationProgress }
  | { phase: 'refused'; message: string };

function cancellationResolved(item: ManagedSubscription): boolean {
  return (
    item.canCancel === false &&
    ['cancellation_scheduled', 'ended', 'refunded'].includes(item.status)
  );
}

function subscriptionDate(value: string): Date | undefined {
  // Accept RFC 3339 timestamps with an explicit zone. Date alone accepts
  // impossible calendar dates and normalizes them into a different month.
  const parts =
    /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  if (!parts || parts[0] !== value) return;
  const [year, month, day] = parts.slice(1).map(Number);
  // Year 0001 includes the backend's unknown-date sentinel.
  if (year < 2 || month < 1 || month > 12 || day < 1) return;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > days[month - 1]) return;
  return new Date(value);
}

@Component({
  selector: 'sneat-subscription-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    CurrencyPipe,
    DatePipe,
    IonButton,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonItem,
    IonItemDivider,
    IonLabel,
    IonList,
    IonSelect,
    IonSelectOption,
  ],
  styles: `
    .cancellation-action {
      max-inline-size: 100%;
      height: auto;
      min-height: 36px;
      white-space: normal;
    }

    .cancellation-action::part(native) {
      padding-block: 8px;
    }
  `,
  template: `
    @let cancellationState = cancellation();
    @if (!identity()) {
      <ion-card
        ><ion-card-content
          >Sign in to manage your subscriptions.</ion-card-content
        ></ion-card
      >
    } @else {
      @if (cancellationState.phase === 'submitting') {
        <p role="status">Requesting cancellation…</p>
      } @else if (busy() && cancellationState.phase !== 'unconfirmed') {
        <p role="status">Checking your subscriptions…</p>
      }
      @if (
        cancellationState.phase === 'refused' ||
        (error() && cancellationState.phase !== 'unconfirmed')
      ) {
        <ion-card
          ><ion-card-content>
            @if (cancellationState.phase === 'refused') {
              <p #operationError role="alert" tabindex="-1">
                {{ cancellationState.message }}
              </p>
            }
            @if (error()) {
              <p role="alert">{{ error() }}</p>
            }
            <ion-button
              #retryDetails
              fill="outline"
              [disabled]="busy()"
              (click)="retrySubscriptionDetails()"
              >Retry</ion-button
            >
          </ion-card-content></ion-card
        >
      }
      @if (!accountId()) {
        @if (!busy() && !error() && !items().length) {
          <p>No subscriptions found.</p>
        }
        <ion-list aria-label="Your subscriptions">
          @for (item of items(); track item.accountId) {
            <ion-item
              button
              detail
              [routerLink]="[basePath(), item.accountId]"
              [queryParams]="query()"
            >
              <ion-label class="ion-text-wrap"
                ><h2>{{ item.label }} · {{ item.spaceTitle }}</h2>
                <p>{{ status(item) }}</p>
                @if (item.priceConfirmed) {
                  <p>
                    {{ item.renewalMinor / 100 | currency: item.currency }} /
                    {{ item.period }}
                  </p>
                }
                <p>Reference {{ item.accountId.slice(-8) }}</p>
              </ion-label>
            </ion-item>
          }
        </ion-list>
        @if (next()) {
          <ion-button fill="clear" [disabled]="busy()" (click)="loadMore()"
            >Show more subscriptions</ion-button
          >
        }
      } @else if (selected(); as item) {
        @let dates = accessDates();
        @let unconfirmed = cancellationState.phase === 'unconfirmed';
        @let renewalCancelled =
          item.status === 'cancellation_scheduled' && !unconfirmed;
        <ion-card>
          <ion-item-divider color="light">
            <ion-label class="ion-text-wrap"
              ><h2>{{ item.label }}</h2></ion-label
            >
          </ion-item-divider>
          <ion-card-content>
            <p>
              Receiving space: <strong>{{ item.spaceTitle }}</strong>
            </p>
            @if (!renewalCancelled && !unconfirmed) {
              <p #cancellationStatus tabindex="-1">{{ status(item) }}</p>
            }
            @if (item.priceConfirmed) {
              <p>
                Regular price:
                {{ item.regularMinor / 100 | currency: item.currency }} /
                {{ item.period }}
              </p>
              @if (item.discountPercent) {
                <p>
                  {{
                    item.launchDiscount
                      ? 'Launch discount'
                      : 'Renewal discount'
                  }}: {{ item.discountPercent }}%
                </p>
              }
              <p>
                <strong
                  >{{
                    renewalCancelled || unconfirmed || dates.scheduledEnd
                      ? 'Price per period'
                      : 'Renewal'
                  }}: {{ item.renewalMinor / 100 | currency: item.currency }} /
                  {{ item.period }}</strong
                >
              </p>
            } @else {
              <p>Price requires a payment status check.</p>
            }
            @if (dates.paidThrough) {
              <p>
                Paid through
                {{ dates.paidThrough | date: 'mediumDate' : 'UTC' }}
              </p>
            }
            <div aria-live="polite">
              @if (renewalCancelled) {
                <div #cancellationStatus tabindex="-1">
                  @if (dates.accessEnd) {
                    <p>
                      Renewal cancelled. Access ends
                      {{ dates.accessEnd | date: 'mediumDate' : 'UTC' }}.
                    </p>
                  } @else {
                    <p>Renewal cancelled.</p>
                    @if (dates.scheduledEnd) {
                      <p>
                        Subscription is scheduled to end
                        {{ dates.scheduledEnd | date: 'mediumDate' : 'UTC' }}.
                      </p>
                    }
                    <p>The access end date could not be verified.</p>
                  }
                </div>
              }
            </div>
            @if (resume(item); as continuation) {
              <ion-button
                [routerLink]="continuation.path"
                [queryParams]="continuation.query"
                >{{
                  item.status === 'setup_required'
                    ? 'Finish subscription setup'
                    : 'Check payment status'
                }}</ion-button
              >
            }
            @if (!transferView() && item.canTransfer) {
              <ion-button
                fill="outline"
                [routerLink]="[basePath(), item.accountId, 'transfer']"
                [queryParams]="transferQuery()"
                [disabled]="busy()"
                >Transfer paid access</ion-button
              >
            }
            @if (
              !transferView() &&
              item.canCancel &&
              !unconfirmed &&
              cancellationState.phase !== 'refused'
            ) {
              <ion-button
                #cancelTrigger
                [hidden]="showConfirmation()"
                [style.display]="showConfirmation() ? 'none' : null"
                fill="clear"
                color="danger"
                [disabled]="busy()"
                (click)="openCancellation()"
                >Cancel renewal</ion-button
              >
            }
          </ion-card-content>
        </ion-card>
        @if (cancellationState.phase === 'unconfirmed') {
          <ion-card>
            <ion-item-divider color="light">
              <ion-label class="ion-text-wrap">
                <h2 #cancellationStatus tabindex="-1">
                  Cancellation hasn’t been confirmed
                </h2>
              </ion-label>
            </ion-item-divider>
            <ion-card-content>
              @if (cancellationState.outcome?.message; as message) {
                <p>The last reported cancellation status was “{{ message }}”</p>
              } @else if (cancellationState.outcome?.kind === 'closed') {
                <p>The last report said the cancellation request had closed.</p>
              } @else {
                <p>Your request may still take effect.</p>
              }
              <p>
                Check whether your subscription details confirm cancellation. If
                it remains unconfirmed, contact support with reference
                {{ item.accountId.slice(-8) }}.
              </p>
              @if (busy()) {
                <p role="status">Checking cancellation status…</p>
              }
              @if (error()) {
                <p role="alert">{{ error() }}</p>
              }
              <ion-button
                #checkCancellation
                class="cancellation-action"
                fill="outline"
                [disabled]="busy()"
                (click)="checkCancellationStatus()"
                >Check cancellation status</ion-button
              >
            </ion-card-content>
          </ion-card>
        }
        @if (showConfirmation() && item.canCancel) {
          <ion-card>
            <ion-item-divider color="light">
              <ion-label>
                <h2 #cancelHeading tabindex="-1">Confirm cancellation</h2>
              </ion-label>
            </ion-item-divider>
            <ion-card-content>
              <p>
                Cancel renewal for {{ item.label }} in {{ item.spaceTitle }}?
              </p>
              @if (dates.paidThrough) {
                <p>
                  Paid through
                  {{ dates.paidThrough | date: 'mediumDate' : 'UTC' }}.
                </p>
              } @else {
                <p>The access end date could not be verified.</p>
              }
              <p>Your other subscriptions won’t change.</p>
              <ion-button
                #confirmButton
                class="cancellation-action"
                color="danger"
                [disabled]="busy()"
                (click)="cancel()"
                >{{
                  dates.paidThrough
                    ? 'Confirm cancellation at period end'
                    : 'Confirm cancellation'
                }}</ion-button
              >
              @if (cancellationState.phase === 'confirming') {
                <ion-button
                  fill="clear"
                  [disabled]="busy()"
                  (click)="keepSubscription()"
                  >Keep subscription</ion-button
                >
              }
            </ion-card-content></ion-card
          >
        }
        @if (transferView()) {
          <ion-card aria-label="Transfer paid access"
            ><ion-card-header
              ><ion-card-title
                >Transfer paid access</ion-card-title
              ></ion-card-header
            >
            <ion-card-content>
              <p>
                Projects stay in {{ item.spaceTitle }}. That space loses this
                subscription's paid access after transfer; normal expiry
                restrictions apply.
              </p>
              <p>
                Billing dates, discount and the original introductory period
                stay unchanged. Separate prepaid capacity and SSO add-ons stay
                in their current space.
              </p>
              <p>
                Transfers with consumed current-period allowance require
                settlement first; transferring never grants a fresh allowance.
              </p>
              @if (!item.canTransfer) {
                <p role="alert">
                  This subscription cannot currently be transferred. Check its
                  payment status first.
                </p>
              }
              <ion-select
                label="Receiving business space"
                interface="popover"
                [value]="target()"
                [disabled]="busy() || !item.canTransfer"
                (ionChange)="target.set($event.detail.value)"
              >
                @for (space of eligibleSpaces(); track space.id) {
                  <ion-select-option [value]="space.id">{{
                    space.title
                  }}</ion-select-option>
                }
              </ion-select>
              @if (!eligibleSpaces().length) {
                <p>No other eligible business space is available.</p>
              }
              <ion-button
                [disabled]="
                  busy() || !target() || !item.canTransfer || !validRequest()
                "
                (click)="transfer()"
                >Confirm transfer of paid access</ion-button
              >
              <ion-button
                fill="clear"
                [routerLink]="[basePath(), item.accountId]"
                [queryParams]="query()"
                [disabled]="busy()"
                >Cancel</ion-button
              >
            </ion-card-content>
          </ion-card>
        }
      }
    }
  `,
})
export class SubscriptionSettingsComponent implements OnDestroy {
  private readonly port = inject(SUBSCRIPTION_SETTINGS, { optional: true });
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly cancelTrigger = viewChild('cancelTrigger', {
    read: ElementRef<HTMLElement>,
  });
  private readonly cancelHeading = viewChild('cancelHeading', {
    read: ElementRef<HTMLElement>,
  });
  private readonly confirmButton = viewChild('confirmButton', {
    read: ElementRef<HTMLElement>,
  });
  private readonly cancellationStatus = viewChild('cancellationStatus', {
    read: ElementRef<HTMLElement>,
  });
  private readonly operationError = viewChild('operationError', {
    read: ElementRef<HTMLElement>,
  });
  private readonly retryDetails = viewChild('retryDetails', {
    read: ElementRef<HTMLElement>,
  });
  private readonly checkCancellation = viewChild('checkCancellation', {
    read: ElementRef<HTMLElement>,
  });
  readonly accountId = input('');
  readonly mode = input<'live' | 'test'>('live');
  readonly transferView = input(false);
  readonly requestId = input('');
  readonly basePath = input('/subscriptions');
  protected readonly identity = signal<string | null>(null);
  protected readonly items = signal<ManagedSubscription[]>([]);
  protected readonly selected = signal<ManagedSubscription | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly next = signal('');
  protected readonly target = signal('');
  protected readonly cancellation = signal<CancellationState>({
    phase: 'idle',
  });
  protected readonly showConfirmation = computed(() => {
    const phase = this.cancellation().phase;
    return phase === 'confirming' || phase === 'submitting';
  });
  protected readonly accessDates = computed(() => {
    const item = this.selected();
    const firstPaid = item && subscriptionDate(item.firstPaidUTC);
    const paidThrough = item && subscriptionDate(item.paidThroughUTC);
    const scheduledEnd = item && subscriptionDate(item.scheduledEndUTC);
    const paid =
      paidThrough && (!firstPaid || paidThrough > firstPaid)
        ? paidThrough
        : undefined;
    const scheduled =
      scheduledEnd && (!firstPaid || scheduledEnd > firstPaid)
        ? scheduledEnd
        : undefined;
    return {
      paidThrough: paid,
      scheduledEnd: scheduled,
      // A schedule alone does not establish access through that date.
      accessEnd: paid && scheduled && scheduled <= paid ? scheduled : undefined,
    };
  });
  protected readonly query = computed(() =>
    this.mode() === 'test' ? { checkout: 'test' } : {},
  );
  protected readonly transferQuery = computed(() => ({
    ...this.query(),
    requestId: `${this.selected()?.bindingRevision ?? 0}-${crypto.randomUUID()}`,
  }));
  protected readonly validRequest = computed(() =>
    /^[A-Za-z0-9_-]{1,128}$/.test(this.requestId()),
  );
  protected readonly eligibleSpaces = computed(() =>
    (this.port?.spaces() ?? []).filter(
      (s) => s.id !== this.selected()?.spaceID,
    ),
  );
  private readonly contextKey = computed(() =>
    [
      this.identity(),
      this.mode(),
      this.accountId(),
      this.transferView(),
      this.requestId(),
    ].join('|'),
  );
  private generation = 0;
  private focusRequest = 0;
  private key = '';
  private readonly stop = this.port?.observeIdentity((id) =>
    this.identity.set(id),
  );
  constructor() {
    effect(() => {
      const key = this.contextKey();
      if (key === this.key) return;
      this.key = key;
      this.generation++;
      this.items.set([]);
      this.selected.set(null);
      this.next.set('');
      this.error.set('');
      this.busy.set(false);
      this.target.set('');
      this.cancellation.set({ phase: 'idle' });
      if (this.identity())
        untracked(() => {
          void this.read(false);
        });
    });
  }
  protected status(item: ManagedSubscription): string {
    return (
      (
        {
          active: 'Active',
          ended: 'Ended',
          refunded: 'Refunded',
          cancellation_scheduled: 'Cancellation scheduled',
          setup_required: 'Payment received · Finish setup',
          check_status: 'Payment status check required',
        } as Record<string, string>
      )[item.status] ?? 'Status unavailable'
    );
  }
  protected resume(item: ManagedSubscription) {
    return this.port?.resume(this.mode(), item);
  }
  private async read(
    more: boolean,
    retryControl?: () => ElementRef<HTMLElement> | undefined,
  ): Promise<void> {
    const context = this.contextKey();
    if (!this.port || !this.identity() || this.busy() || this.key !== context)
      return;
    const generation = this.generation;
    const isCurrent = () =>
      generation === this.generation && context === this.contextKey();
    this.busy.set(true);
    this.error.set('');
    try {
      const accountId = this.accountId();
      if (accountId) {
        const item = await this.port.read(this.mode(), accountId);
        if (!isCurrent()) return;
        if (item.accountId !== accountId)
          throw new Error('Invalid subscription');
        this.selected.set(item);
        const phase = this.cancellation().phase;
        if (cancellationResolved(item)) {
          this.cancellation.set({ phase: 'idle' });
        } else if (!this.transferView() && item.cancellationOutcome) {
          this.cancellation.set({
            phase: 'unconfirmed',
            outcome: item.cancellationOutcome,
          });
        } else if (
          phase !== 'unconfirmed' &&
          (phase === 'refused' || !item.canCancel)
        ) {
          this.cancellation.set({ phase: 'idle' });
        }
      } else {
        const page = await this.port.load(this.mode(), more ? this.next() : '');
        if (isCurrent()) {
          this.items.set([
            ...new Map(
              [...(more ? this.items() : []), ...page.items].map((i) => [
                i.accountId,
                i,
              ]),
            ).values(),
          ]);
          this.next.set(page.next ?? '');
        }
      }
    } catch (error) {
      if (isCurrent()) this.error.set(this.port.message(error));
    } finally {
      if (isCurrent()) {
        this.busy.set(false);
        if (retryControl) {
          const phase = this.cancellation().phase;
          this.focusCancellation(
            phase === 'unconfirmed'
              ? this.checkCancellation
              : phase === 'refused'
                ? retryControl
                : this.cancellationStatus,
            true,
          );
        }
      }
    }
  }
  refresh(): void {
    if (!this.busy()) void this.read(false);
  }
  protected retrySubscriptionDetails(): void {
    void this.read(
      false,
      this.cancellation().phase === 'refused' ? this.retryDetails : undefined,
    );
  }
  protected loadMore(): void {
    void this.read(true);
  }
  protected checkCancellationStatus(): void {
    if (this.cancellation().phase === 'unconfirmed')
      void this.read(false, this.checkCancellation);
  }

  private classifyCancellation(
    error: unknown,
  ): SubscriptionCancellationOutcome | undefined {
    try {
      return this.port?.cancellationOutcome?.(error);
    } catch {
      // Classification is optional. The cancellation itself remains unconfirmed.
      return undefined;
    }
  }

  protected openCancellation(): void {
    if (this.busy() || this.cancellation().phase !== 'idle') return;
    this.cancellation.set({ phase: 'confirming' });
    this.focusCancellation(this.cancelHeading);
  }

  protected keepSubscription(): void {
    if (this.busy() || this.cancellation().phase !== 'confirming') return;
    this.cancellation.set({ phase: 'idle' });
    this.focusCancellation(this.cancelTrigger);
  }

  private focusCancellation(
    target: () => ElementRef<HTMLElement> | undefined,
    restoreOnlyIfLost = false,
  ): void {
    const generation = this.generation;
    const context = this.contextKey();
    const request = ++this.focusRequest;
    const focus = () => {
      if (
        request !== this.focusRequest ||
        generation !== this.generation ||
        context !== this.contextKey()
      )
        return;
      const element = target()?.nativeElement;
      if (!element) return;
      const document = element.ownerDocument;
      if (
        restoreOnlyIfLost &&
        document.activeElement !== document.body &&
        document.activeElement !== element
      )
        return;
      // An Ionic button's focusable control is inside its shadow root.
      (element.shadowRoot?.querySelector('button') ?? element).focus();
    };
    afterNextRender(
      // Let Ionic attach its shadow controls and slots before moving focus.
      () => requestAnimationFrame(focus),
      { injector: this.injector },
    );
  }

  protected async cancel(): Promise<void> {
    const item = this.selected();
    const context = this.contextKey();
    if (
      !item?.canCancel ||
      !this.port ||
      this.busy() ||
      this.cancellation().phase !== 'confirming' ||
      this.key !== context
    )
      return;
    const generation = this.generation;
    const isCurrent = () =>
      generation === this.generation && context === this.contextKey();
    const confirmButton = this.confirmButton()?.nativeElement;
    const hadConfirmFocus =
      confirmButton &&
      confirmButton.ownerDocument.activeElement === confirmButton;
    this.busy.set(true);
    this.cancellation.set({ phase: 'submitting' });
    this.error.set('');
    try {
      const result = await this.port.cancel(this.mode(), item.accountId);
      if (isCurrent()) {
        if (
          result.accountId === item.accountId &&
          cancellationResolved(result)
        ) {
          this.selected.set(result);
          this.cancellation.set({ phase: 'idle' });
        } else {
          this.cancellation.set({
            phase: 'unconfirmed',
            outcome:
              result.accountId === item.accountId
                ? result.cancellationOutcome
                : undefined,
          });
        }
        this.focusCancellation(this.cancellationStatus, true);
      }
    } catch (error) {
      if (isCurrent()) {
        const outcome = this.classifyCancellation(error);
        if (outcome?.kind === 'refused') {
          this.cancellation.set({ phase: 'refused', message: outcome.message });
        } else {
          this.cancellation.set({ phase: 'unconfirmed', outcome });
        }
        if (hadConfirmFocus) {
          this.focusCancellation(
            outcome?.kind === 'refused'
              ? this.operationError
              : this.cancellationStatus,
            true,
          );
        }
      }
    } finally {
      if (isCurrent()) this.busy.set(false);
    }
  }
  protected async transfer(): Promise<void> {
    const item = this.selected();
    if (
      !item ||
      !this.port ||
      this.busy() ||
      !this.validRequest() ||
      !this.eligibleSpaces().some((s) => s.id === this.target()) ||
      !item.canTransfer
    )
      return;
    const generation = this.generation;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.port.transfer(
        this.mode(),
        item,
        this.target(),
        this.requestId(),
      );
      if (generation === this.generation)
        await this.router.navigate([this.basePath(), item.accountId], {
          queryParams: this.query(),
          replaceUrl: true,
        });
    } catch (error) {
      if (generation === this.generation)
        this.error.set(this.port.message(error));
    } finally {
      if (generation === this.generation) this.busy.set(false);
    }
  }
  ngOnDestroy(): void {
    this.generation++;
    this.stop?.();
  }
}

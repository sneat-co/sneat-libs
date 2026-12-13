import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import {
  ManagedSubscription,
  SubscriptionSettingsComponent,
  SUBSCRIPTION_SETTINGS,
  SubscriptionSettingsPort,
} from './subscription-settings.component';

const item: ManagedSubscription = {
  accountId: 'purchase-one',
  planId: 'datatug-business-usage-monthly',
  label: 'DataTug Business',
  period: 'month',
  kind: 'organisation',
  spaceID: 'source',
  spaceTitle: 'Acme',
  status: 'active',
  paidThroughUTC: '2026-11-13T10:00:00Z',
  scheduledEndUTC: '0001-01-01T00:00:00Z',
  firstPaidUTC: '2026-10-13T10:00:00Z',
  currency: 'EUR',
  regularMinor: 9900,
  renewalMinor: 6930,
  discountPercent: 30,
  priceConfirmed: true,
  launchDiscount: true,
  bindingRevision: 1,
  canCancel: true,
  canTransfer: true,
};
async function setup(accountId = '', transfer = false) {
  let identity!: (value: string | null) => void;
  const port = {
    observeIdentity: vi.fn((callback: (value: string | null) => void) => {
      identity = callback;
      return vi.fn();
    }),
    load: vi.fn().mockResolvedValue({ items: [item] }),
    read: vi.fn().mockResolvedValue(item),
    cancel: vi.fn().mockResolvedValue({
      ...item,
      status: 'cancellation_scheduled',
      canCancel: false,
      scheduledEndUTC: item.paidThroughUTC,
    }),
    transfer: vi.fn().mockResolvedValue(undefined),
    spaces: () => [
      { id: 'source', title: 'Acme' },
      { id: 'target', title: 'Northwind' },
    ],
    message: vi
      .fn()
      .mockReturnValue(
        'Current usage requires settlement. No access was moved.',
      ),
    resume: () => undefined,
  } satisfies SubscriptionSettingsPort;
  await TestBed.configureTestingModule({
    imports: [SubscriptionSettingsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: SUBSCRIPTION_SETTINGS, useValue: port },
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(SubscriptionSettingsComponent);
  fixture.componentRef.setInput('accountId', accountId);
  fixture.componentRef.setInput('mode', 'test');
  fixture.componentRef.setInput('transferView', transfer);
  fixture.componentRef.setInput('requestId', 'stable-request');
  const navigate = vi
    .spyOn(TestBed.inject(Router), 'navigate')
    .mockResolvedValue(true);
  await fixture.whenStable();
  const button = (name: string) =>
    [...fixture.nativeElement.querySelectorAll('ion-button')].find(
      (element: unknown) =>
        (element as HTMLElement).textContent?.trim() === name,
    ) as HTMLElement;
  return { fixture, port, identity, navigate, button };
}
it('loads only for a ready identity, pages without duplicates and discards previous-account data', async () => {
  const { fixture, port, identity } = await setup();
  expect(port.load).not.toHaveBeenCalled();
  identity('buyer');
  await fixture.whenStable();
  expect(port.load).toHaveBeenCalledWith('test', '');
  expect(fixture.nativeElement.textContent).toContain(
    'DataTug Business · Acme',
  );
  identity(null);
  await fixture.whenStable();
  expect(fixture.nativeElement.textContent).not.toContain('Acme');
  expect(fixture.nativeElement.textContent).toContain('Sign in');
});
it('cancels only after explicit confirmation and never double-submits', async () => {
  const { fixture, port, identity, button } = await setup('purchase-one');
  identity('buyer');
  await fixture.whenStable();
  expect(port.cancel).not.toHaveBeenCalled();
  button('Cancel renewal').click();
  await fixture.whenStable();
  expect(fixture.nativeElement.textContent).toContain(
    'Your other subscriptions won’t change.',
  );
  expect(fixture.nativeElement.textContent).toContain(
    'Paid through Nov 13, 2026',
  );
  button('Keep subscription').click();
  await fixture.whenStable();
  expect(port.cancel).not.toHaveBeenCalled();
  button('Cancel renewal').click();
  await fixture.whenStable();
  let finish!: (value: ManagedSubscription) => void;
  port.cancel.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const confirm = button('Confirm cancellation at period end');
  confirm.click();
  confirm.click();
  expect(port.cancel).toHaveBeenCalledTimes(1);
  finish({
    ...item,
    status: 'cancellation_scheduled',
    canCancel: false,
    scheduledEndUTC: item.paidThroughUTC,
  });
  await fixture.whenStable();
  expect(fixture.nativeElement.textContent).toMatch(
    /Renewal cancelled\. Access ends\s+Nov 13, 2026\./,
  );
});
it.each([
  ['unknown', '0001-01-01T00:00:00Z'],
  ['empty', ''],
  ['invalid', 'invalid date'],
  ['February 30', '2027-02-30T10:00:00Z'],
  ['a non-leap February 29', '2027-02-29T10:00:00Z'],
  ['a non-leap century', '2100-02-29T10:00:00Z'],
  ['April 31', '2027-04-31T10:00:00Z'],
  ['an omitted timezone', '2027-02-01T10:00:00'],
  ['a missing time', '2027-02-01'],
  ['an invalid hour', '2027-02-01T24:00:00Z'],
  ['an invalid offset', '2027-02-01T10:00:00+24:00'],
  ['a trailing newline', '2027-02-01T10:00:00Z\n'],
  ['before the first payment', '2026-10-12T10:00:00Z'],
  ['equal to the first payment', item.firstPaidUTC],
])(
  'allows eligible cancellation when the paid-through date is %s',
  async (_, paidThroughUTC) => {
    const { fixture, port, identity, button } = await setup(item.accountId);
    const subscription = {
      ...item,
      status: 'check_status',
      paidThroughUTC,
      priceConfirmed: false,
    };
    port.read.mockResolvedValue(subscription);
    port.cancel.mockRejectedValueOnce(new Error('cancellation resolving'));
    port.message.mockReturnValue('Cancellation status is still being checked.');
    port.cancel.mockResolvedValue({
      ...subscription,
      status: 'cancellation_scheduled',
      canCancel: false,
    });
    identity('buyer');
    await fixture.whenStable();
    button('Cancel renewal').click();
    await fixture.whenStable();
    const details = fixture.nativeElement as HTMLElement;
    expect(details.textContent).toContain(
      'The access end date could not be verified.',
    );
    expect(details.textContent).not.toMatch(
      /paid through|access remains|access ends|0001/i,
    );
    button('Confirm cancellation').click();
    await fixture.whenStable();
    expect(details.querySelector('[role="alert"]')?.textContent).toBe(
      'Cancellation status is still being checked.',
    );
    button('Confirm cancellation').click();
    await fixture.whenStable();
    expect(port.cancel.mock.calls).toEqual([
      ['test', item.accountId],
      ['test', item.accountId],
    ]);
    expect(details.textContent).toContain('Renewal cancelled.');
    expect(details.textContent).toContain(
      'The access end date could not be verified.',
    );
    expect(details.textContent).not.toMatch(
      /paid through|access remains|access ends|0001/i,
    );
    expect(button('Cancel renewal')).toBeUndefined();
    expect(button('Confirm cancellation')).toBeUndefined();
  },
);
it.each([
  ['0001-01-01T00:00:00Z', false, false],
  ['2026-12-13T10:00:00Z', true, true],
  ['2026-10-12T10:00:00Z', false, true],
])(
  'separates the access end from a cancellation date of %s',
  async (scheduledEndUTC, showSchedule, showPaidThrough) => {
    const { fixture, port, identity, button } = await setup(item.accountId);
    port.read.mockResolvedValue({
      ...item,
      status: 'cancellation_scheduled',
      paidThroughUTC: showPaidThrough
        ? item.paidThroughUTC
        : '0001-01-01T00:00:00Z',
      scheduledEndUTC,
      canCancel: false,
    });
    identity('buyer');
    await fixture.whenStable();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Renewal cancelled.');
    expect(text).toContain('Price per period');
    expect(text).toContain('The access end date could not be verified.');
    expect(text.includes('Subscription is scheduled to end')).toBe(
      showSchedule,
    );
    expect(text.includes('Paid through')).toBe(showPaidThrough);
    expect(text).not.toMatch(/access ends|0001/i);
    expect(button('Cancel renewal')).toBeUndefined();
  },
);
it('does not present a billing schedule alone as a verified access end', async () => {
  const { fixture, port, identity } = await setup(item.accountId);
  port.read.mockResolvedValue({
    ...item,
    status: 'cancellation_scheduled',
    paidThroughUTC: '0001-01-01T00:00:00Z',
    scheduledEndUTC: '2026-11-13T10:00:00Z',
    canCancel: false,
  });
  identity('buyer');
  await fixture.whenStable();
  const text = fixture.nativeElement.textContent;
  expect(text).toMatch(/Subscription is scheduled to end\s+Nov 13, 2026\./);
  expect(text).toContain('The access end date could not be verified.');
  expect(text).not.toMatch(/paid through|access ends|0001/i);
});
it('discards a delayed cancellation result after the payer changes', async () => {
  const { fixture, port, identity, button } = await setup(item.accountId);
  identity('buyer');
  await fixture.whenStable();
  button('Cancel renewal').click();
  await fixture.whenStable();
  let finish!: (value: ManagedSubscription) => void;
  port.cancel.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  button('Confirm cancellation at period end').click();
  port.read.mockResolvedValue({ ...item, spaceTitle: 'Northwind' });
  identity('another-buyer');
  await fixture.whenStable();
  const details = fixture.nativeElement as HTMLElement;
  const heading = details.querySelector('h2');
  expect(heading).not.toBeNull();
  if (heading) {
    heading.tabIndex = -1;
    heading.focus();
  }
  finish({
    ...item,
    status: 'cancellation_scheduled',
    canCancel: false,
  });
  await fixture.whenStable();
  expect(fixture.nativeElement.textContent).toContain('Northwind');
  expect(details.ownerDocument.activeElement === heading).toBe(true);
  expect(fixture.nativeElement.textContent).not.toContain('Renewal cancelled');
  expect(button('Confirm cancellation at period end')).toBeUndefined();
});
it('keeps projects/add-ons explicit and retries transfer with the same operation ID', async () => {
  const { fixture, port, identity, button, navigate } = await setup(
    'purchase-one',
    true,
  );
  identity('buyer');
  await fixture.whenStable();
  expect(fixture.nativeElement.textContent).toContain('Projects stay in Acme');
  expect(fixture.nativeElement.textContent).toContain('SSO add-ons stay');
  fixture.nativeElement
    .querySelector('ion-select')
    .dispatchEvent(
      new CustomEvent('ionChange', { detail: { value: 'target' } }),
    );
  await fixture.whenStable();
  port.transfer.mockRejectedValueOnce(new Error('settlement'));
  button('Confirm transfer of paid access').click();
  await fixture.whenStable();
  expect(fixture.nativeElement.textContent).toContain('No access was moved');
  expect(navigate).not.toHaveBeenCalled();
  button('Confirm transfer of paid access').click();
  await fixture.whenStable();
  expect(port.transfer).toHaveBeenNthCalledWith(
    1,
    'test',
    item,
    'target',
    'stable-request',
  );
  expect(port.transfer).toHaveBeenNthCalledWith(
    2,
    'test',
    item,
    'target',
    'stable-request',
  );
  expect(navigate).toHaveBeenCalledWith(['/subscriptions', 'purchase-one'], {
    queryParams: { checkout: 'test' },
    replaceUrl: true,
  });
});
it('ignores a delayed detail after sign-out and rejects stale transfer choices', async () => {
  const { fixture, port, identity, button } = await setup('purchase-one', true);
  let finish!: (value: ManagedSubscription) => void;
  port.read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  identity('buyer');
  await fixture.whenStable();
  identity(null);
  finish(item);
  await fixture.whenStable();
  expect(fixture.nativeElement.textContent).not.toContain('Acme');
  identity('buyer');
  await fixture.whenStable();
  fixture.componentRef.setInput('requestId', '../invalid');
  await fixture.whenStable();
  fixture.nativeElement
    .querySelector('ion-select')
    .dispatchEvent(
      new CustomEvent('ionChange', { detail: { value: 'source' } }),
    );
  button('Confirm transfer of paid access').click();
  await fixture.whenStable();
  expect(port.transfer).not.toHaveBeenCalled();
});

it.each([
  ['2028-02-29T23:59:59.123456789Z', 'Feb 29, 2028'],
  ['2028-03-01T10:00:00+14:00', 'Feb 29, 2028'],
  ['2400-02-29T10:00:00Z', 'Feb 29, 2400'],
])('displays the verified billing date in UTC for %s', async (date, label) => {
  const { fixture, port, identity, button } = await setup(item.accountId);
  port.read.mockResolvedValue({
    ...item,
    paidThroughUTC: date,
    scheduledEndUTC: date,
    status: 'cancellation_scheduled',
    canCancel: false,
  });
  identity('buyer');
  await fixture.whenStable();
  const details = fixture.nativeElement as HTMLElement;
  expect(details.textContent).toContain(`Paid through ${label}`);
  expect(details.textContent?.replace(/\s+/g, ' ')).toContain(
    `Renewal cancelled. Access ends ${label}.`,
  );
  expect(button('Cancel renewal')).toBeUndefined();
});

it('treats a nonexistent scheduled date as unknown without extending access', async () => {
  const { fixture, port, identity } = await setup(item.accountId);
  port.read.mockResolvedValue({
    ...item,
    status: 'cancellation_scheduled',
    paidThroughUTC: '2027-03-05T10:00:00Z',
    scheduledEndUTC: '2027-02-30T10:00:00Z',
    canCancel: false,
  });
  identity('buyer');
  await fixture.whenStable();
  const details = fixture.nativeElement as HTMLElement;
  expect(details.textContent).toContain('Paid through Mar 5, 2027');
  expect(details.textContent).toContain(
    'The access end date could not be verified.',
  );
  expect(details.textContent).not.toMatch(/access ends|Mar 2, 2027/i);
});

it('focuses confirmation, returns to its opener, and focuses the result', async () => {
  const { fixture, port, identity, button } = await setup(item.accountId);
  const details = fixture.nativeElement as HTMLElement;
  const active = () => details.ownerDocument.activeElement;
  const focused = (element: HTMLElement) =>
    expect(active() === element).toBe(true);
  const focusableButton = (label: string) => {
    const host = button(label);
    const native = host.shadowRoot?.querySelector('button');
    if (!native) host.tabIndex = 0;
    return native ?? host;
  };

  identity('buyer');
  await fixture.whenStable();
  const opener = focusableButton('Cancel renewal');
  opener.focus();
  focused(button('Cancel renewal'));
  button('Cancel renewal').click();
  await fixture.whenStable();
  await vi.waitFor(() =>
    expect(active()?.textContent === 'Confirm cancellation').toBe(true),
  );

  const keep = focusableButton('Keep subscription');
  keep.focus();
  button('Keep subscription').click();
  await fixture.whenStable();
  await vi.waitFor(() => focused(button('Cancel renewal')));

  button('Cancel renewal').click();
  await fixture.whenStable();
  const confirm = focusableButton('Confirm cancellation at period end');
  port.cancel.mockRejectedValueOnce(new Error('Retry'));
  confirm.focus();
  button('Confirm cancellation at period end').click();
  await fixture.whenStable();
  await vi.waitFor(() => focused(button('Confirm cancellation at period end')));
  expect(details.querySelector('[role="alert"]')).not.toBeNull();

  button('Confirm cancellation at period end').click();
  await fixture.whenStable();
  await vi.waitFor(() =>
    expect(active()?.textContent?.trim().replace(/\s+/g, ' ')).toBe(
      'Renewal cancelled. Access ends Nov 13, 2026.',
    ),
  );
});

it('preserves focus on Back when a pending cancellation succeeds', async () => {
  const { fixture, port, identity, button } = await setup(item.accountId);
  const details = fixture.nativeElement as HTMLElement;
  const document = details.ownerDocument;
  const back = document.createElement('a');
  back.href = '/subscriptions';
  back.textContent = 'Back';
  details.before(back);
  try {
    let finish!: (value: ManagedSubscription) => void;
    port.cancel.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    identity('buyer');
    await fixture.whenStable();
    button('Cancel renewal').click();
    await fixture.whenStable();
    button('Confirm cancellation at period end').click();
    expect(port.cancel).toHaveBeenCalledOnce();

    back.focus();
    expect(document.activeElement === back).toBe(true);
    finish({
      ...item,
      status: 'cancellation_scheduled',
      canCancel: false,
      scheduledEndUTC: item.paidThroughUTC,
    });
    await fixture.whenStable();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    expect(details.textContent).toContain('Renewal cancelled.');
    expect(document.activeElement === back).toBe(true);
  } finally {
    back.remove();
  }
});

import { defineSneatSignIn } from './index';
import type { SneatSignInActions, SneatSignInElement } from './index';

let element: SneatSignInElement;

function find<E extends HTMLElement>(selector: string): E {
  const match = element.shadowRoot?.querySelector<E>(selector);
  expect(match, selector).toBeTruthy();
  return match as E;
}

async function mount(
  markup: string,
  actions: SneatSignInActions,
  configure?: (element: SneatSignInElement) => void,
): Promise<void> {
  const parent = document.createElement('div');
  parent.innerHTML = markup;
  element = parent.firstElementChild as SneatSignInElement;
  element.actions = actions;
  configure?.(element);
  document.body.append(element);
  defineSneatSignIn();
  await vi.waitFor(() =>
    expect(element.shadowRoot?.querySelector('[role=status]')).toBeTruthy(),
  );
}

function submit(): void {
  find<HTMLFormElement>('form').dispatchEvent(
    new SubmitEvent('submit', { cancelable: true }),
  );
}

function setInput(name: string, value: string): void {
  const input = find<HTMLInputElement>(`[name=${name}]`);
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

afterEach(() => element?.remove());

it('localizes a signup form, including field feedback and upgrades of host overrides', async () => {
  const signUpWithEmail = vi.fn().mockResolvedValue(undefined);
  await mount(
    '<sneat-sign-in lang="ru-RU" providers="google.com" initial-mode="sign-up" email></sneat-sign-in>',
    { signUpWithEmail },
    (widget) => {
      widget.labels = { email: 'Рабочая почта' };
      widget.initialEmail = 'member@example.com';
    },
  );
  expect(find('label[for=email]').textContent).toBe('Рабочая почта');
  expect(find<HTMLInputElement>('[name=email]').value).toBe(
    'member@example.com',
  );
  expect(find('.provider').textContent?.trim()).toBe('Войти через Google');
  expect(find('.submit').textContent?.trim()).toBe('Создать аккаунт');
  const password = find<HTMLInputElement>('[name=password]');
  expect(password.getAttribute('autocomplete')).toBe('new-password');
  expect(password.getAttribute('aria-describedby')).toBe('password-hint');

  submit();
  await vi.waitFor(() =>
    expect(find('#password-error').textContent).toContain(
      'не менее 6 символов',
    ),
  );
  expect(password.getAttribute('aria-describedby')).toBe('password-error');
  expect(password.getAttribute('aria-invalid')).toBe('true');
  expect(element.shadowRoot?.activeElement).toBe(password);
  expect(signUpWithEmail).not.toHaveBeenCalled();
  element.lang = 'unknown';
  await vi.waitFor(() =>
    expect(find('#password-error').textContent).toContain(
      'at least 6 characters',
    ),
  );
  expect(find('label[for=email]').textContent).toBe('Рабочая почта');

  setInput('password', 'longer');
  submit();
  expect(signUpWithEmail).toHaveBeenCalledExactlyOnceWith(
    'member@example.com',
    'longer',
    expect.any(AbortSignal),
  );
});

it('inherits the page language and preserves the per-provider label override', async () => {
  const previous = document.documentElement.lang;
  document.documentElement.lang = 'fr';
  try {
    await mount(
      '<sneat-sign-in providers="google.com,github.com"></sneat-sign-in>',
      { signInWithProvider: vi.fn() },
      (widget) => {
        widget.labels = { providerButton: 'Continuer avec {provider}' };
        widget.providerLabels = { 'google.com': 'Google Workspace' };
      },
    );
    expect(find('[data-provider="google.com"]').textContent?.trim()).toBe(
      'Google Workspace',
    );
    expect(find('[data-provider="github.com"]').textContent?.trim()).toBe(
      'Continuer avec GitHub',
    );
    expect(find('[role=group]').getAttribute('aria-label')).toBe(
      'Modes de connexion',
    );
  } finally {
    document.documentElement.lang = previous;
  }
});

it('offers a passwordless request only when configured and shows an account-neutral confirmation', async () => {
  const signInWithEmail = vi.fn();
  const requestEmailSignInLink = vi.fn().mockRejectedValue({
    code: 'auth/user-not-found',
    message: 'private SDK payload',
  });
  await mount('<sneat-sign-in email></sneat-sign-in>', { signInWithEmail });
  expect(element.shadowRoot?.querySelector('.links button')).toBeNull();

  element.actions = { signInWithEmail, requestEmailSignInLink };
  await vi.waitFor(() =>
    expect(find('.links button').textContent?.trim()).toBe(
      'Get a sign-in link',
    ),
  );
  setInput('email', 'member@example.com');
  find<HTMLButtonElement>('.links button').click();
  await vi.waitFor(() =>
    expect(find('.submit').textContent?.trim()).toBe('Send sign-in link'),
  );
  expect(element.shadowRoot?.querySelector('[name=password]')).toBeNull();
  expect(element.shadowRoot?.activeElement).toBe(find('[name=email]'));
  submit();
  await vi.waitFor(() =>
    expect(find('[role=status]').textContent).toContain(
      'you’ll receive a sign-in link',
    ),
  );
  expect(requestEmailSignInLink).toHaveBeenCalledExactlyOnceWith(
    'member@example.com',
    expect.any(AbortSignal),
  );
  expect(signInWithEmail).not.toHaveBeenCalled();
  expect(element.shadowRoot?.textContent).not.toContain('private SDK payload');
});

it('completes email links only on the explicit callback form and handles an expired link safely', async () => {
  const completeEmailSignInLink = vi
    .fn()
    .mockRejectedValueOnce({
      code: 'auth/expired-action-code',
      message: 'private link token',
    })
    .mockResolvedValueOnce(undefined);
  await mount(
    '<sneat-sign-in email lang="ru" initial-mode="complete-email-link"></sneat-sign-in>',
    { completeEmailSignInLink },
  );
  expect(completeEmailSignInLink).not.toHaveBeenCalled();
  expect(
    element.shadowRoot?.querySelector('[name=password], .links button'),
  ).toBeNull();
  expect(find('.submit').textContent?.trim()).toBe('Войти по ссылке из письма');
  submit();
  await vi.waitFor(() =>
    expect(find('#email-error').textContent).toContain('действительный адрес'),
  );
  expect(find('[name=email]').getAttribute('aria-describedby')).toBe(
    'email-error',
  );
  expect(completeEmailSignInLink).not.toHaveBeenCalled();

  setInput('email', 'member@example.com');
  submit();
  await vi.waitFor(() =>
    expect(find('[role=alert]').textContent).toContain(
      'срок действия ссылки истёк',
    ),
  );
  expect(element.shadowRoot?.textContent).not.toContain('private link token');
  submit();
  await vi.waitFor(() =>
    expect(find<HTMLInputElement>('[name=email]').value).toBe(''),
  );
  expect(completeEmailSignInLink).toHaveBeenLastCalledWith(
    'member@example.com',
    expect.any(AbortSignal),
  );
  expect(completeEmailSignInLink).toHaveBeenCalledTimes(2);
});

it('filters and orders providers, guards concurrent calls, and permits cancellation', async () => {
  const signInWithProvider = vi.fn(() => new Promise<never>(() => undefined));
  await mount(
    '<sneat-sign-in providers="github.com, invalid, google.com, github.com" cancelable></sneat-sign-in>',
    { signInWithProvider },
  );
  const buttons = [
    ...(element.shadowRoot?.querySelectorAll<HTMLButtonElement>('.provider') ??
      []),
  ];
  expect(buttons.map(({ dataset }) => dataset.provider)).toEqual([
    'google.com',
    'github.com',
  ]);
  expect(buttons[0].querySelector('svg path')).toBeTruthy();
  buttons[0].click();
  buttons[1].click();
  expect(signInWithProvider).toHaveBeenCalledExactlyOnceWith(
    'google.com',
    expect.any(AbortSignal),
  );
  expect(element.shadowRoot?.querySelector('form')).toBeNull();
  await vi.waitFor(() =>
    expect(find('button.link').textContent?.trim()).toBe('Stop waiting'),
  );
  find<HTMLButtonElement>('button.link').click();
  await vi.waitFor(() =>
    expect(find('[role=status]').textContent).toContain('Stopped waiting'),
  );
  expect(element.shadowRoot?.activeElement).toBe(buttons[0]);
});

it('validates email and passwords, handles mode changes, and keeps reset account-neutral', async () => {
  const signInWithEmail = vi.fn().mockResolvedValue(undefined);
  const signUpWithEmail = vi.fn().mockResolvedValue(undefined);
  const resetPassword = vi.fn().mockRejectedValue({
    code: 'auth/user-not-found',
    message: 'raw firebase error',
  });
  await mount(
    '<sneat-sign-in email><span slot="signup-note">Access is granted separately.</span></sneat-sign-in>',
    { signInWithEmail, signUpWithEmail, resetPassword },
  );
  submit();
  await vi.waitFor(() =>
    expect(find('[role=alert]').textContent).toContain(
      'Enter a valid email address',
    ),
  );
  expect(signInWithEmail).not.toHaveBeenCalled();
  setInput('email', 'member@example.com');
  setInput('password', 'secret');
  const modeButtons = [
    ...(element.shadowRoot?.querySelectorAll<HTMLButtonElement>(
      '.links button',
    ) ?? []),
  ];
  modeButtons[0].click();
  await vi.waitFor(() =>
    expect(find<HTMLButtonElement>('.submit').textContent?.trim()).toBe(
      'Create account',
    ),
  );
  expect(find<HTMLInputElement>('[name=password]').value).toBe('');
  expect(
    (find('slot[name=signup-note]') as HTMLSlotElement).assignedElements()[0]
      .textContent,
  ).toContain('Access is granted separately');
  setInput('password', 'short');
  submit();
  expect(signUpWithEmail).not.toHaveBeenCalled();
  setInput('password', 'longer');
  submit();
  await vi.waitFor(() =>
    expect(find<HTMLButtonElement>('.submit').textContent?.trim()).toBe(
      'Sign in',
    ),
  );
  expect(signUpWithEmail).toHaveBeenCalledExactlyOnceWith(
    'member@example.com',
    'longer',
    expect.any(AbortSignal),
  );
  expect(find<HTMLInputElement>('[name=email]').value).toBe('');
  find<HTMLButtonElement>('.links button:last-child').click();
  await vi.waitFor(() =>
    expect(find<HTMLButtonElement>('.submit').textContent?.trim()).toBe(
      'Send password reset link',
    ),
  );
  setInput('email', 'member@example.com');
  submit();
  await vi.waitFor(() =>
    expect(find('[role=status]').textContent).toContain(
      'If an account exists for this email',
    ),
  );
  expect(find('[role=alert]').textContent).not.toContain('raw firebase error');
});

it('projects managed email, stays safe on disconnect, and remounts cleanly', async () => {
  let rejectSignIn!: (reason: unknown) => void;
  const pending = new Promise((_, reject) => {
    rejectSignIn = reject;
  });
  const signInWithProvider = vi.fn(() => pending);
  await mount(
    '<sneat-sign-in providers="google.com" managed-email><button slot="email-form">Host email flow</button></sneat-sign-in>',
    { signInWithProvider },
  );
  const slot = find<HTMLSlotElement>('slot[name=email-form]');
  expect(slot.assignedElements()[0].textContent).toBe('Host email flow');
  expect(element.shadowRoot?.querySelector('form')).toBeNull();
  expect(slot.parentElement?.tagName).toBe('DIV');
  expect(slot.closest('[inert]')).toBeNull();
  find<HTMLButtonElement>('.provider').click();
  await vi.waitFor(() => expect(slot.closest('[inert]')).toBeTruthy());
  rejectSignIn({ message: 'private SDK error' });
  await vi.waitFor(() => {
    expect(slot.closest('[inert]')).toBeNull();
    expect(find('[role=alert]').textContent).toContain('Couldn’t sign you in');
  });
  expect(find('[role=alert]').textContent).not.toContain('private SDK error');
  element.remove();
  document.body.append(element);
  await vi.waitFor(() => expect(find('[role=alert]').textContent).toBe(''));
});

it.each([
  '<input id="email" slot="email-form" type="email">',
  '<div slot="email-form"><button disabled>Unavailable</button><input id="email" type="email"></div>',
])(
  'focuses an assigned email control and respects the disabled slot',
  async (content) => {
    await mount(`<sneat-sign-in managed-email>${content}</sneat-sign-in>`, {});
    const email = element.querySelector<HTMLInputElement>('#email');
    const launcher = document.createElement('button');
    element.before(launcher);
    try {
      launcher.focus();
      element.focus();
      expect(document.activeElement).toBe(email);

      element.disabled = true;
      launcher.focus();
      element.focus();
      expect(document.activeElement).toBe(launcher);
      expect(find('slot').closest('[inert]')).toBeTruthy();
    } finally {
      launcher.remove();
    }
  },
);

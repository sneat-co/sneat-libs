import {
  ApplicationRef,
  ComponentRef,
  createComponent,
  provideZonelessChangeDetection,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import {
  OAUTH_PROVIDER_IDS,
  type OAuthProviderLabels,
  type SneatSignInActions,
  type SneatSignInElement,
  type SneatSignInInitialMode,
} from './sign-in-contract';
import { resolveSignInLabels, type SneatSignInLabels } from './sign-in-labels';
import { sneatSignInStyles } from './sign-in-styles';
import { SignInViewComponent } from './sign-in-view.component';

const tag = 'sneat-sign-in';
const controls =
  'button, input:not([type=hidden]), select, textarea, a[href], [tabindex]';

function focusControl(element: HTMLElement, options: FocusOptions): boolean {
  if (
    element.tabIndex < 0 ||
    element.matches(':disabled, [disabled], [aria-disabled=true]') ||
    element.closest('[hidden], [inert]')
  )
    return false;
  element.focus(options);
  return element.matches(':focus');
}

/** Register the custom element once in the current browser. */
export function defineSneatSignIn(): void {
  if (typeof customElements === 'undefined' || customElements.get(tag)) return;

  let standaloneApplication: Promise<ApplicationRef> | undefined;
  let stylesheet: CSSStyleSheet | undefined;
  function styles(root: ShadowRoot, url: string | null): void {
    root.querySelector('link, style')?.remove();
    if (
      'adoptedStyleSheets' in root &&
      typeof CSSStyleSheet !== 'undefined' &&
      typeof CSSStyleSheet.prototype.replaceSync === 'function'
    ) {
      if (!stylesheet) {
        stylesheet = new CSSStyleSheet();
        stylesheet.replaceSync(sneatSignInStyles);
      }
      root.adoptedStyleSheets = [stylesheet];
    } else if (url) {
      const link = root.ownerDocument.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      root.prepend(link);
    } else {
      const style = root.ownerDocument.createElement('style');
      style.textContent = sneatSignInStyles;
      root.prepend(style);
    }
  }

  customElements.define(
    tag,
    class extends HTMLElement implements SneatSignInElement {
      static readonly observedAttributes = [
        'providers',
        'email',
        'managed-email',
        'cancelable',
        'disabled',
        'stylesheet',
        'busy-label',
        'providers-label',
        'separator-label',
        'lang',
      ];

      readonly #root = this.attachShadow({ mode: 'open' });
      #view?: ComponentRef<SignInViewComponent>;
      #actions?: SneatSignInActions;
      #providerLabels: OAuthProviderLabels = {};
      #labels: Partial<SneatSignInLabels> = {};
      #initialEmail = '';
      #focusOptions?: FocusOptions;
      #mountId = 0;

      get actions(): SneatSignInActions | undefined {
        return this.#actions;
      }
      set actions(actions: SneatSignInActions | undefined) {
        this.#actions = actions;
        this.#view?.setInput('actions', actions);
      }

      get providerLabels(): OAuthProviderLabels {
        return this.#providerLabels;
      }
      set providerLabels(labels: OAuthProviderLabels) {
        this.#providerLabels = labels ?? {};
        this.#view?.setInput('providerLabels', this.#providerLabels);
      }

      get labels(): Partial<SneatSignInLabels> {
        return this.#labels;
      }
      set labels(labels: Partial<SneatSignInLabels> | undefined) {
        this.#labels = labels ?? {};
        this.#view?.setInput('labels', this.#labels);
      }

      get initialEmail(): string {
        return this.#initialEmail;
      }
      set initialEmail(email: string | undefined) {
        this.#initialEmail = typeof email === 'string' ? email : '';
        this.#view?.setInput('initialEmail', this.#initialEmail);
      }

      get disabled(): boolean {
        return this.hasAttribute('disabled');
      }
      set disabled(value: boolean) {
        this.toggleAttribute('disabled', value);
      }

      connectedCallback(): void {
        // Preserve properties assigned before the lazy bundle defined the element.
        for (const property of [
          'actions',
          'providerLabels',
          'labels',
          'initialEmail',
          'disabled',
        ] as const) {
          this.#upgradeProperty(property);
        }
        styles(this.#root, this.getAttribute('stylesheet'));
        const mountId = ++this.#mountId;
        standaloneApplication ??= createApplication({
          providers: [provideZonelessChangeDetection()],
        }).catch((error: unknown) => {
          standaloneApplication = undefined;
          throw error;
        });
        void standaloneApplication
          .then((app) => {
            if (mountId === this.#mountId) this.#mount(app);
          })
          .catch(() => {
            if (mountId !== this.#mountId) return;
            const notice = this.ownerDocument.createElement('p');
            notice.setAttribute('role', 'alert');
            notice.className = 'error';
            notice.textContent = resolveSignInLabels(
              this.#language(),
              this.#labels,
            ).loadFailed;
            this.#root.append(notice);
          });
      }

      disconnectedCallback(): void {
        ++this.#mountId;
        this.#view?.destroy();
        this.#view = undefined;
        this.#focusOptions = undefined;
        this.#root.replaceChildren();
      }

      attributeChangedCallback(name: string): void {
        if (name === 'stylesheet') {
          if (this.isConnected)
            styles(this.#root, this.getAttribute('stylesheet'));
        } else {
          this.#updateInputs();
        }
      }

      override focus(options: FocusOptions = {}): void {
        this.#view?.changeDetectorRef.detectChanges();
        if (!this.#view) {
          this.#focusOptions = options;
          return;
        }
        if (
          Array.from(this.#root.querySelectorAll<HTMLElement>(controls)).some(
            (control) => focusControl(control, options),
          )
        )
          return;

        const slot = this.#root.querySelector<HTMLSlotElement>(
          'slot[name=email-form]',
        );
        if (slot && !slot.closest('[inert]')) {
          for (const assigned of slot.assignedElements({ flatten: true })) {
            if (
              assigned instanceof HTMLElement &&
              assigned.matches(controls) &&
              focusControl(assigned, options)
            )
              return;
            if (
              Array.from(assigned.querySelectorAll<HTMLElement>(controls)).some(
                (control) => focusControl(control, options),
              )
            )
              return;
          }
        }
        super.focus(options);
      }

      #upgradeProperty<Key extends keyof SneatSignInElement>(
        property: Key,
      ): void {
        if (!Object.hasOwn(this, property)) return;
        const value = this[property];
        Reflect.deleteProperty(this, property);
        this[property] = value;
      }

      #language(): string {
        return (
          this.closest('[lang]')?.getAttribute('lang') ||
          this.ownerDocument.documentElement.lang
        );
      }

      #initialMode(): SneatSignInInitialMode {
        const mode = this.getAttribute('initial-mode');
        return mode === 'sign-up' ||
          mode === 'request-email-link' ||
          mode === 'complete-email-link'
          ? mode
          : 'sign-in';
      }

      #mount(app: ApplicationRef): void {
        const hostElement = this.ownerDocument.createElement('div');
        this.#root.append(hostElement);
        this.#view = createComponent(SignInViewComponent, {
          hostElement,
          environmentInjector: app.injector,
        });
        this.#view.setInput('actions', this.#actions);
        this.#view.setInput('providerLabels', this.#providerLabels);
        this.#view.setInput('labels', this.#labels);
        this.#view.setInput('initialEmail', this.#initialEmail);
        this.#view.setInput('initialMode', this.#initialMode());
        this.#updateInputs();
        app.attachView(this.#view.hostView);
        this.#view.changeDetectorRef.detectChanges();
        if (this.#focusOptions) {
          this.focus(this.#focusOptions);
          this.#focusOptions = undefined;
        }
      }

      #updateInputs(): void {
        const view = this.#view;
        if (!view) return;
        const requested =
          this.getAttribute('providers')
            ?.split(',')
            .map((id) => id.trim()) ?? [];
        const allowed = OAUTH_PROVIDER_IDS.filter((id) =>
          requested.includes(id),
        );
        view.setInput('lang', this.#language());
        view.setInput('providers', allowed);
        view.setInput('emailEnabled', this.hasAttribute('email'));
        view.setInput('managedEmail', this.hasAttribute('managed-email'));
        view.setInput('disabled', this.disabled);
        view.setInput('cancelable', this.hasAttribute('cancelable'));
        view.setInput(
          'busyLabel',
          this.getAttribute('busy-label') ?? undefined,
        );
        view.setInput(
          'providersLabel',
          this.getAttribute('providers-label') ?? undefined,
        );
        view.setInput(
          'separatorLabel',
          this.getAttribute('separator-label') ?? undefined,
        );
      }
    },
  );
}

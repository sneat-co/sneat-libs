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
} from './sign-in-contract';
import { sneatSignInStyles } from './sign-in-styles';
import { SignInViewComponent } from './sign-in-view.component';

const tag = 'sneat-sign-in';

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
      ];

      readonly #root = this.attachShadow({ mode: 'open' });
      #view?: ComponentRef<SignInViewComponent>;
      #actions?: SneatSignInActions;
      #providerLabels: OAuthProviderLabels = {};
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

      get disabled(): boolean {
        return this.hasAttribute('disabled');
      }
      set disabled(value: boolean) {
        this.toggleAttribute('disabled', value);
      }

      connectedCallback(): void {
        // Preserve properties assigned before the lazy bundle defined the element.
        if (Object.hasOwn(this, 'actions')) {
          const actions = this.actions;
          delete this.actions;
          this.actions = actions;
        }
        if (Object.hasOwn(this, 'providerLabels')) {
          const labels = this.providerLabels;
          Reflect.deleteProperty(this, 'providerLabels');
          this.providerLabels = labels;
        }
        if (Object.hasOwn(this, 'disabled')) {
          const disabled = this.disabled;
          Reflect.deleteProperty(this, 'disabled');
          this.disabled = disabled;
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
            notice.textContent =
              'Couldn’t load sign-in. Reload this page and try again.';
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
        const control = this.#root.querySelector<HTMLElement>(
          'button:not(:disabled), input:not(:disabled)',
        );
        if (control) {
          control.focus(options);
        } else if (!this.#view) {
          this.#focusOptions = options;
        } else {
          super.focus(options);
        }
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
        const allowed = requested.filter(
          (id): id is (typeof OAUTH_PROVIDER_IDS)[number] =>
            OAUTH_PROVIDER_IDS.some((provider) => provider === id),
        );
        view.setInput('providers', [...new Set(allowed)]);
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
          this.getAttribute('providers-label') ?? 'Sign-in providers',
        );
        view.setInput(
          'separatorLabel',
          this.getAttribute('separator-label') ?? 'or',
        );
      }
    },
  );
}

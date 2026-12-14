export const OAUTH_PROVIDER_IDS = [
  'google.com',
  'apple.com',
  'microsoft.com',
  'facebook.com',
  'github.com',
] as const;

export type OAuthProviderId = (typeof OAUTH_PROVIDER_IDS)[number];
export type OAuthProviderLabels = Readonly<
  Partial<Record<OAuthProviderId, string>>
>;

/** The host owns authentication, session state, and what happens after success. */
export interface SneatSignInActions {
  readonly signInWithProvider?: (
    id: OAuthProviderId,
    signal: AbortSignal,
  ) => Promise<unknown>;
  readonly signInWithEmail?: (
    email: string,
    password: string,
    signal: AbortSignal,
  ) => Promise<unknown>;
  readonly signUpWithEmail?: (
    email: string,
    password: string,
    signal: AbortSignal,
  ) => Promise<unknown>;
  readonly resetPassword?: (
    email: string,
    signal: AbortSignal,
  ) => Promise<unknown>;
}

export interface SneatSignInElement extends HTMLElement {
  actions?: SneatSignInActions;
  providerLabels: OAuthProviderLabels;
  disabled: boolean;
}

declare global {
  interface HTMLElementTagNameMap {
    'sneat-sign-in': SneatSignInElement;
  }
}

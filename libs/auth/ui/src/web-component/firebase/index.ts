import type { OAuthProviderId } from '@sneat/auth-ui/web-component';
import type { Auth, AuthProvider } from 'firebase/auth';

export type FirebaseSignInSdk = Pick<
  typeof import('firebase/auth'),
  | 'browserPopupRedirectResolver'
  | 'GoogleAuthProvider'
  | 'GithubAuthProvider'
  | 'OAuthProvider'
  | 'signInWithPopup'
  | 'signInWithEmailAndPassword'
  | 'createUserWithEmailAndPassword'
  | 'sendPasswordResetEmail'
> &
  Partial<Pick<typeof import('firebase/auth'), 'FacebookAuthProvider'>>;

function providerFor(
  id: OAuthProviderId,
  sdk: FirebaseSignInSdk,
): AuthProvider {
  switch (id) {
    case 'google.com': {
      const provider = new sdk.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return provider;
    }
    case 'github.com':
      return new sdk.GithubAuthProvider();
    case 'apple.com': {
      const provider = new sdk.OAuthProvider(id);
      provider.addScope('email');
      provider.addScope('name');
      return provider;
    }
    case 'microsoft.com': {
      const provider = new sdk.OAuthProvider(id);
      provider.setCustomParameters({ prompt: 'select_account' });
      return provider;
    }
    case 'facebook.com':
      if (sdk.FacebookAuthProvider) return new sdk.FacebookAuthProvider();
  }
  throw Object.assign(new Error('Unsupported sign-in provider'), {
    code: 'auth/operation-not-allowed',
  });
}

/** Bind auth operations to the host's Firebase instance and its own SDK imports. */
export function createFirebaseSignInActions(
  auth: Auth,
  sdk: FirebaseSignInSdk,
) {
  return {
    signInWithProvider: async (id: OAuthProviderId) =>
      sdk.signInWithPopup(
        auth,
        providerFor(id, sdk),
        sdk.browserPopupRedirectResolver,
      ),
    signInWithEmail: (email: string, password: string) =>
      sdk.signInWithEmailAndPassword(auth, email, password),
    signUpWithEmail: (email: string, password: string) =>
      sdk.createUserWithEmailAndPassword(auth, email, password),
    resetPassword: (email: string) => sdk.sendPasswordResetEmail(auth, email),
  };
}

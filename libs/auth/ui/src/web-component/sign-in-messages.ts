export type SignInOperation = 'provider' | 'login' | 'signup' | 'reset';

export function authErrorCode(error: unknown): string | undefined {
  return error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : undefined;
}

export const resetConfirmation =
  'If an account exists for this email, you’ll receive a password reset link.';

export function safeAuthMessage(
  code: string | undefined,
  operation: SignInOperation,
): string {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'The sign-in window was closed. Try again when you’re ready.';
    case 'auth/popup-blocked':
      return 'Allow pop-ups for this site and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'Use the sign-in method you originally used to create your account.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      if (operation === 'login')
        return 'Check your email and password and try again.';
      break;
    case 'auth/email-already-in-use':
      return 'Sign in or reset your password if you already have an account.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Check your connection and try again.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is unavailable.';
  }
  switch (operation) {
    case 'reset':
      return 'Couldn’t send a password reset link. Try again.';
    case 'signup':
      return 'Couldn’t create your account. Try again.';
    default:
      return 'Couldn’t sign you in. Try again.';
  }
}

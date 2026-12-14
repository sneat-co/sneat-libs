import type { SignInLabel } from './sign-in-labels';

export type SignInOperation =
  'provider' | 'login' | 'signup' | 'reset' | 'request-link' | 'complete-link';

export function authErrorCode(error: unknown): string | undefined {
  return error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : undefined;
}

/** Use fixed message keys so raw SDK errors and action links stay private. */
export function safeAuthMessage(
  code: string | undefined,
  operation: SignInOperation,
): SignInLabel {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'popupClosed';
    case 'auth/popup-blocked':
      return 'popupBlocked';
    case 'auth/account-exists-with-different-credential':
      return 'differentCredential';
    case 'auth/invalid-email':
      return 'invalidEmail';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      if (operation === 'login') return 'wrongPassword';
      if (operation === 'complete-link') return 'emailLinkInvalid';
      break;
    case 'auth/email-already-in-use':
      return 'accountExists';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'weakPassword';
    case 'auth/too-many-requests':
      return 'tooManyAttempts';
    case 'auth/network-request-failed':
      return 'networkFailed';
    case 'auth/operation-not-allowed':
      return 'methodUnavailable';
  }
  switch (operation) {
    case 'reset':
      return 'resetFailed';
    case 'request-link':
      return 'requestLinkFailed';
    case 'complete-link':
      return 'emailLinkInvalid';
    case 'signup':
      return 'signupFailed';
    default:
      return 'signInFailed';
  }
}

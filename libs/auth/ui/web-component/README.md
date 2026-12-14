# Sneat sign-in Web Component

Use the Angular-rendered `<sneat-sign-in>` on an existing website. The
self-contained browser entry can load on demand and uses one zoneless Angular
application per page. Each element owns its own form and feedback. The host
supplies the authentication callbacks and handles navigation or access checks.

```html
<sneat-sign-in
  providers="google.com,github.com,apple.com,microsoft.com"
  email
></sneat-sign-in>
```

```js
import { defineSneatSignIn } from '@sneat/auth-ui/web-component/browser';
import {
  signInWithProvider,
  signInWithEmail,
  signUpWithEmail,
  resetPassword,
} from './site-auth.js';

defineSneatSignIn();
const form = document.querySelector('sneat-sign-in');
form.actions = {
  signInWithProvider,
  signInWithEmail,
  signUpWithEmail,
  resetPassword,
};
```

Set `providers` to a comma-separated allowlist of canonical Firebase provider
IDs in display order. Supported providers are `google.com`, `apple.com`,
`microsoft.com`, `facebook.com`, and `github.com`. Include `email` for native
email input, login, account creation, and password reset. To use an existing
Angular email flow, use `managed-email` and set `slot="email-form"` on the
form or its wrapper. Angular applications can import the regular
`@sneat/auth-ui/web-component` entry. `AuthPanelComponent` uses this layout
when its `useWebComponentProviders` option is enabled.

Each callback receives a trailing `AbortSignal`. Use `cancelable` to give users
**Stop waiting** and cap the wait at 120 seconds for a provider popup and 25
seconds for email. On cancellation, the callback still owns its SDK and any
late session result. Check the signal before advancing the host session.
Rejected Firebase error codes map to safe copy. Authentication data stays in
callbacks, and the element announces a generic password reset confirmation.
Place signup-specific copy in `slot="signup-note"`.

For Firebase, import `createFirebaseSignInActions` from
`@sneat/auth-ui/web-component/firebase`. Pass your initialized `Auth` and the
SDK functions it already uses. The helper adds the provider parameters and
returns Firebase results to your private callbacks. The host chooses the
SDK, initializes the app, and controls persistence and sign-out.

Set `disabled` while the page is transitioning between sessions. Set
`providerLabels` to override the default provider button text with localized
strings. The element’s `focus()` method moves focus to the first enabled
control.

The component inherits the site’s color and typography. Customize it with
`--sneat-sign-in-accent`, `--sneat-sign-in-accent-text`,
`--sneat-sign-in-surface`, `--sneat-sign-in-border`, `--sneat-sign-in-muted`,
`--sneat-sign-in-danger`, `--sneat-sign-in-radius`, or the exported parts on
buttons, fields, status, and errors. The component uses a constructed
stylesheet. For older browsers under a strict Content Security Policy,
serve the exported `sneatSignInStyles` string as same-origin CSS and set
`stylesheet="/path/to/sign-in.css"` on the element.

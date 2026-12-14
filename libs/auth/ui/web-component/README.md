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
IDs. The display order is `google.com`, `apple.com`,
`microsoft.com`, `facebook.com`, and `github.com`. Include `email` for native
email input, login, account creation, and password reset. To use an existing
Angular email flow, use `managed-email` and set `slot="email-form"` on the
form or its wrapper. Angular applications can import the regular
`@sneat/auth-ui/web-component` entry. `AuthPanelComponent` uses this layout
by default, including when a site supplies a partial `AUTH_PANEL_UI_CONFIG`.
Set `useWebComponentProviders: false` to use the Ionic provider list. Both
layouts use the same Angular email form and authentication service.

### Language and starting form

Set `lang` on the element to choose English (`en`), Spanish (`es`), German
(`de`), French (`fr`), Brazilian Portuguese (`pt-BR`), or Russian (`ru`). The
widget reads its page or enclosing `lang` at mount and uses English when the
language is unsupported. Setting `element.lang` updates the visible text,
including validation, progress, and existing error feedback. `element.labels`
accepts a `Partial<SneatSignInLabels>` with plain text overrides. The
`providerButton` label uses `{provider}` for the brand name, and the existing
`providerLabels` property can override individual provider buttons.

With `email`, set `initial-mode="sign-up"` to open account creation. The
default is `sign-in`. The starting mode takes effect when the element mounts.
Set `element.initialEmail` to prefill the editable address from the host’s
existing state. The element keeps entered addresses in the form for the
current interaction.

### Passwordless email links

The host supplies link actions just as it supplies password actions. Assign
`requestEmailSignInLink(email, signal)` to reveal **Get a sign-in link** on the
email sign-in form. For an email-link-only entry page, use `email` and
`initial-mode="request-email-link"`. Send the request through the site’s
configured service and supply its validated callback URL. The form confirms
the request with the same wording for every address.

On the callback route, verify the action link in the host and pass it to the
host’s authentication client. Mount a separate email-only element to finish
sign-in. For a fresh browser, let the user type the address that received the
link. A host-provided prefill can come from its existing session state.

```html
<sneat-sign-in email initial-mode="complete-email-link"></sneat-sign-in>
```

```js
import { defineSneatSignIn } from '@sneat/auth-ui/web-component/browser';
import { completeEmailSignInLink } from './site-auth.js';

defineSneatSignIn();
document.querySelector('sneat-sign-in').actions = { completeEmailSignInLink };
```

The host owns the action-link URL, session, and post-sign-in destination. Use
the address entered in the form or a host-owned prefill. Keep the action link
in the host callback’s scope. If it has expired, give users a way back to the
site’s request screen.

Each callback receives a trailing `AbortSignal`. Use `cancelable` to give users
**Stop waiting** and cap the wait at 120 seconds for a provider popup and 25
seconds for email. On cancellation, the callback still owns its SDK and any
late session result. Check the signal before advancing the host session.
Rejected Firebase error codes map to safe copy. Authentication data stays in
callbacks, and the element announces a generic password reset confirmation.
Place signup-specific copy in `slot="signup-note"`.

### Firebase and cancellation

For Firebase, import `createFirebaseSignInActions` from
`@sneat/auth-ui/web-component/firebase`. Pass your initialized `Auth` and the
SDK functions it already uses. The helper adds the provider parameters and
returns Firebase results to your private callbacks. The host chooses the
SDK, initializes the app, and controls persistence and sign-out.

Firebase operations already in flight can finish after the element times out,
the user stops waiting, or the element disconnects. The adapter returns the
raw Firebase promise. For an in-memory operator session, serialize attempts
outside the element and check the signal before advancing the site session.
Clean up a late result only while it is still the session you own.

```js
import { createFirebaseSignInActions } from '@sneat/auth-ui/web-component/firebase';
import { signOut } from 'firebase/auth';
import {
  auth,
  firebaseSdk,
  checkOperatorAccess,
  openDashboard,
} from './site-auth.js';

const firebaseActions = createFirebaseSignInActions(auth, firebaseSdk);
let pending = false;
form.actions = {
  async signInWithProvider(id, signal) {
    if (pending) throw new Error('A sign-in attempt is still pending.');
    pending = true;
    try {
      const { user } = await firebaseActions.signInWithProvider(id);
      let accepted = false;
      try {
        signal.throwIfAborted();
        const operator = await checkOperatorAccess(user, signal);
        signal.throwIfAborted();
        accepted = true;
        openDashboard(operator);
      } finally {
        if (!accepted && auth.currentUser === user) await signOut(auth);
      }
    } finally {
      pending = false;
    }
  },
};
```

Keep the pending flag in the site session controller so it survives a remount.
Share the guard across authentication methods that use the same Firebase
instance. If a Firebase auth observer drives navigation, gate it until the
host accepts the result. Mark the result accepted before navigating because
successful navigation can disconnect the element.

### Focus and appearance

Set `disabled` while the page is transitioning between sessions. Managed email
controls are also inert during a provider attempt. Set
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

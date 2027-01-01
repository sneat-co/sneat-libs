## 0.27.71 (2027-01-01)

### 🩹 Fixes

- Referral links take short codes next to the long ones. ([8b2e710](https://github.com/sneat-co/sneat-libs/commit/8b2e710))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.70 (2026-12-30)

### 🩹 Fixes

- Preserve focus when the registration country record arrives before the save response. ([74de3c4](https://github.com/sneat-co/sneat-libs/commit/74de3c4))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.69 (2026-12-30)

### 🩹 Fixes

- Offer an optional preferred currency after confirming the user's country of residence. ([df1e8cf](https://github.com/sneat-co/sneat-libs/commit/df1e8cf))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.68 (2026-12-30)

### 🩹 Fixes

- The country card's "Choose another country" button opens the searchable list. A failed save can be tried again, keyboard focus stays in the card, and the card waits for the record of a person who has just signed in. ([ae91fee](https://github.com/sneat-co/sneat-libs/commit/ae91fee))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.67 (2026-12-30)

### 🩹 Fixes

- Add `updateSpaceTitle()` to `SpaceService`, for an owner or admin to rename a Space. ([0c68cfa](https://github.com/sneat-co/sneat-libs/commit/0c68cfa))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.66 (2026-12-29)

### 🩹 Fixes

- Create a top-level group from the unfiltered Spaces card and restore its draft after sign-in. ([183a1dc](https://github.com/sneat-co/sneat-libs/commit/183a1dc))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.65 (2026-12-26)

### 🩹 Fixes

- Add `status` to Space briefs, `isSpaceArchived()` to @sneat/core, and `archiveSpace()`/`restoreSpace()` to `SpaceService`; leave archived Spaces out of Space lists and automatic redirects, and list them under "Archived" in `SpacesCardComponent`. ([90dbe5a](https://github.com/sneat-co/sneat-libs/commit/90dbe5a))

## 0.27.64 (2026-12-16)

### 🩹 Fixes

- Add configurable AUTH_LOGIN_PATH and createLoginRedirectGuard/createLoginRedirectRoute to @sneat/auth-core and @sneat/auth-ui, add parentSpaceID to IUserSpaceBrief, and exclude product-owned child Spaces (committedme) from generic SpacesMenuComponent and SpacesCardComponent by default. ([713b8e3](https://github.com/sneat-co/sneat-libs/commit/713b8e3))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.63 (2026-12-15)

### 🩹 Fixes

- Add AUTH_UI_CONFIG, basicAuthRoutes, login readiness state machine, email-link and SSO returnTo sanitization, and CSS custom property overrides for the sign-in Web Component. ([b091522](https://github.com/sneat-co/sneat-libs/commit/b091522))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.62 (2026-12-14)

### 🩹 Fixes

- Use the shared sign-in Web Component by default in Angular auth panels, with an explicit compatibility setting for the Ionic provider list. ([dd27eb0](https://github.com/sneat-co/sneat-libs/commit/dd27eb0))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.61 (2026-12-14)

### 🩹 Fixes

- Add localized labels, optional email-link actions, and accessible field feedback to the sign-in Web Component. ([1e434d0](https://github.com/sneat-co/sneat-libs/commit/1e434d0))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.60 (2026-12-14)

### 🩹 Fixes

- Fix fresh-browser email-link confirmation and preserve provider button focus during managed sign-in. ([6c25940](https://github.com/sneat-co/sneat-libs/commit/6c25940))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.59 (2026-12-14)

### 🩹 Fixes

- Add a browser-native Sneat sign-in component and enable it as an option for Angular quick login. ([b087fb3](https://github.com/sneat-co/sneat-libs/commit/b087fb3))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.58 (2026-12-13)

### 🩹 Fixes

- @sneat/components keeps unconfirmed cancellation visible while buyers check subscription status. ([053672d](https://github.com/sneat-co/sneat-libs/commit/053672d))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.57 (2026-12-13)

### 🩹 Fixes

- @sneat/components keeps renewal cancellation available when paid access dates cannot be verified and distinguishes the renewal schedule from the access end. ([d9d0ceb](https://github.com/sneat-co/sneat-libs/commit/d9d0ceb))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.56 (2026-12-11)

### 🩹 Fixes

- space-components: per-space watches stay open after a space switch (sneat-libs#226). `SpaceBaseComponent` now ends them with a new non-replaying `spaceIDSwitched$` instead of `spaceIDChanged$`, whose `shareReplay(1)` replayed the current ID and ended a newly added `takeUntil` watch at once. This covers `takeUntilSpaceIdChanged()`, the space record watch, `SpaceModuleBaseComponent`'s module record watch and `SpaceItemPageBaseComponent`'s item watch (an item page switched to another space and item never loaded the item). Subclasses that call `takeUntil(this.spaceIDChanged$)` themselves should use `takeUntilSpaceIdChanged()`. ([#226](https://github.com/sneat-co/sneat-libs/pull/226))
- auth-core, auth-ui: an email sign-up sends one `init_user_record` request, not two. The sign-up form starts the attempt with `SneatUserService.expectEmailSignUp` before it creates the account, then reports the new uid (`accountCreated`) once the API has its token, or withdraws the attempt if creation failed. Until then the service holds the init of an account with that email, for at most the readiness timeout, after which it fails and offers Retry rather than send without the account's token. It then sends the form's request (names and Space) in place of the minimal one, keeps the bounded readiness wait, and sends the same request again on Retry. auth-ui needs this auth-core release: the release preparation raises auth-ui's `@sneat/auth-core` peer minimum to this version. ([475907d](https://github.com/sneat-co/sneat-libs/commit/475907d))

  auth-core: an `init_user_record` request that never answers is now bounded too. After `userRecordReadinessTimeoutMs` without a reply the service cancels it and marks the record failed, so Retry appears; a reply in time hands over to the existing readiness wait.

  api-public, auth-core, auth-ui: the API token the email sign-up form sets no longer outlives its account. `SneatApiService.setApiAuthToken(token, uid?)` tags the token with its account, and `clearApiAuthTokenUnlessFor(uid?)` drops a tagged token once another account, or none, is signed in; `SneatUserService` calls it on sign-out and identity changes. A token set without a uid, and any token an API auth adapter resolves, is left alone. auth-core and auth-ui need this api-public release, since an older API client ignores the uid tag: the release preparation raises their `@sneat/api` peer minimum, and `@sneat/api`'s `@sneat/api-public` peer minimum, to this version.

- auth-core: a new account no longer hangs on "Preparing your account…" when the user-record listener misses the record. If the record hasn't arrived 5 seconds after `init_user_record` succeeds, `SneatUserService` reads it directly and becomes ready. If the record still isn't there it fails, and Retry initializes again. ([5e82dc9](https://github.com/sneat-co/sneat-libs/commit/5e82dc9))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.55 (2026-12-10)

### 🩹 Fixes

- auth-core: web sign-in with Google, Microsoft and GitHub (and native Microsoft sign-in) always shows the provider's account chooser (`prompt: select_account`), so Sneat apps on different origins don't silently reuse the last account. ([ae97815](https://github.com/sneat-co/sneat-libs/commit/ae97815))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.54 (2026-12-07)

### 🩹 Fixes

- Add an i18n language service and language selector, and translate the auth UI into six languages. The `?lang` query sets the language, and the choice is remembered. ([f296bff](https://github.com/sneat-co/sneat-libs/commit/f296bff))
- Spaces card: a guest can name a new Space before signing in. The name is kept for 10 minutes in this tab and restored after sign-in, and Create must be selected again. Drafts belong to the signed-in user who saved them and can be discarded. A request that may have been committed is remembered and clears itself once the Space appears. ([bfb4918](https://github.com/sneat-co/sneat-libs/commit/bfb4918))
- Switch the UI language in place: `@sneat/core` adds `SneatLanguageService` (a `lang` signal resolved from `?lang`, `sneat.lang`, then the browser, with the locale and Ionic button texts) and `provideSneatLanguage()`; `@sneat/ui` adds the `sneat-language-selector` menu; `@sneat/auth-ui`'s sign-in screens and menu item read typed label sets in English, Spanish, German, French, Portuguese (BR) and Russian. Apps stay English until they call `provideSneatLanguage()`. ([ee6f764](https://github.com/sneat-co/sneat-libs/commit/ee6f764))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok

## 0.27.53 (2026-11-20)

### 🩹 Fixes

- `@sneat/auth-ui`: the "Sign in with company SSO" button on the shared sign-in panel is now off by default. A website opts in with `showCompanySso: true` in its `AUTH_PANEL_UI_CONFIG`. This is a behaviour change for every app that serves the shared auth routes: an app that wants the button must set the flag when it bumps to this release. The `/sso` routes themselves are unchanged.

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.52 (2026-11-19)

### 🩹 Fixes

- `@sneat/app-auth`: Firebase Analytics now lives in its own module, so an app that composes `provideSneatFirebaseAuth()`/`provideSneatFirestore()` without `provideSneatFirebaseAnalytics()` no longer ships `firebase/analytics` (and `@firebase/installations`) in its bundle. Exports are unchanged; apps using `provideSneatFirebase()`, `provideSneatFirebaseAnalytics()` or `provideSneatAuthenticatedProviders()` keep Firebase Analytics as before. ([c902e97](https://github.com/sneat-co/sneat-libs/commit/c902e97))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.51 (2026-11-05)

### 🩹 Fixes

- Explain a sign-in that did not complete on the login page: a failed or silently empty redirect sign-in (and popup errors) now show a summary, the Firebase error code and host, and short hints, with Try again and Dismiss. An unreachable Telegram login server shows an inline message instead of failing silently. ([51841f5](https://github.com/sneat-co/sneat-libs/commit/51841f5))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.50 (2026-11-03)

This was a version bump only, there were no code changes.

## 0.27.49 (2026-11-02)

This was a version bump only, there were no code changes.

## 0.27.48 (2026-11-01)

This was a version bump only, there were no code changes.

## 0.27.47 (2026-11-01)

This was a version bump only, there were no code changes.

## 0.27.46 (2026-10-28)

This was a version bump only, there were no code changes.

## 0.27.45 (2026-10-27)

This was a version bump only, there were no code changes.

## 0.27.44 (2026-10-27)

### 🩹 Fixes

- Keep authenticated Telegram linking usable after a same-principal token refresh while preserving readiness and identity-loss fences. ([a484c30](https://github.com/sneat-co/sneat-libs/commit/a484c30))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.43 (2026-10-26)

This was a version bump only, there were no code changes.

## 0.27.42 (2026-10-26)

This was a version bump only, there were no code changes.

## 0.27.41 (2026-10-22)

This was a version bump only, there were no code changes.

## 0.27.40 (2026-10-20)

This was a version bump only, there were no code changes.

## 0.27.39 (2026-10-20)

This was a version bump only, there were no code changes.

## 0.27.38 (2026-10-18)

This was a version bump only, there were no code changes.

## 0.27.37 (2026-10-18)

This was a version bump only, there were no code changes.

## 0.27.36 (2026-10-17)

This was a version bump only, there were no code changes.

## 0.27.35 (2026-10-17)

This was a version bump only, there were no code changes.

## 0.27.34 (2026-10-16)

This was a version bump only, there were no code changes.

## 0.27.33 (2026-10-14)

Adds an optional initial sign-in or sign-up mode to AuthPanel. Existing defaults and later user switching are preserved.

## 0.27.32 (2026-10-13)

This was a version bump only, there were no code changes.

## 0.27.31 (2026-10-12)

This was a version bump only, there were no code changes.

## 0.27.30 (2026-10-09)

Adds a reusable inline sign-in and signup panel, shared persisted-account readiness checks, and recovery from account setup or sign-in failures. Preserves validated checkout continuations through email-link and SSO sign-in. The auth-ui package requires auth-core 0.27.30 or a compatible newer patch.

## 0.27.29 (2026-10-07)

Adds `@sneat/structured-data`, a reusable read-only Angular and PrimeNG viewer for JSON, YAML, and HCL. It supports configurable tables, objects and lists, accordion sections, wrapping inline scalar lists, source locations, and bounded repository configuration resolution. HCL expressions are preserved without evaluation; parser and configuration errors retain access to the original source.

## 0.27.28 (2026-10-07)

Includes a reusable contact-role assignment editor and assignment model, with null-safe handling of assignment changes. Also suppresses alerts for expected permission-denied errors and fixes a race in Space data-object subscriptions.

## 0.27.27 (2026-09-24)

This was a version bump only, there were no code changes.

## 0.27.26 (2026-09-15)

This was a version bump only, there were no code changes.

## 0.27.25 (2026-09-11)

This was a version bump only, there were no code changes.

## 0.27.24 (2026-09-10)

This was a version bump only, there were no code changes.

## 0.27.23 (2026-09-10)

This was a version bump only, there were no code changes.

## 0.27.22 (2026-09-10)

This was a version bump only, there were no code changes.

## 0.27.21 (2026-09-10)

This was a version bump only, there were no code changes.

## 0.27.20 (2026-09-08)

This was a version bump only, there were no code changes.

## 0.27.19 (2026-09-08)

This was a version bump only, there were no code changes.

## 0.27.18 (2026-09-08)

This was a version bump only, there were no code changes.

## 0.27.17 (2026-09-07)

This was a version bump only, there were no code changes.

## 0.27.16 (2026-09-06)

This was a version bump only, there were no code changes.

## 0.27.15 (2026-09-06)

This was a version bump only, there were no code changes.

## 0.27.14 (2026-09-06)

This was a version bump only, there were no code changes.

## 0.27.13 (2026-09-05)

### Fixes

- **auth-ui:** replace the universal free/open-source claim with product-neutral Sneat account sign-in copy ([#88](https://github.com/sneat-co/sneat-libs/pull/88))

## 0.27.12 (2026-09-05)

This was a version bump only, there were no code changes.

## 0.27.11 (2026-09-05)

This was a version bump only, there were no code changes.

## 0.27.10 (2026-09-05)

This was a version bump only, there were no code changes.

## 0.27.9 (2026-09-05)

### 🩹 Fixes

- Connect standalone apps running on loopback hosts to the shared local HTTPS API when Firebase emulator mode is enabled. ([c056d7b](https://github.com/sneat-co/sneat-libs/commit/c056d7b))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.8 (2026-09-01)

### 🩹 Fixes

- Allow retry-safe POST requests to refresh an expired authentication token once while keeping mutation retries opt-in. ([#76](https://github.com/sneat-co/sneat-libs/pull/76))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok

## 0.27.7 (2026-08-31)

### 🩹 Fixes

- Publish reusable space selection, shared card/pane styling, and list add/remove animations for consuming Sneat apps. ([f26b46f](https://github.com/sneat-co/sneat-libs/commit/f26b46f))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.6 (2026-08-29)

### 🩹 Fixes

- Add progressive authentication and space-loading support, request blocking for local UI inspection, and shared space extension navigation. ([192ceef](https://github.com/sneat-co/sneat-libs/commit/192ceef))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.5 (2026-08-28)

### 🩹 Fixes

- Fix lazy Ionic NavController provider for authenticated space routes. ([faf690e](https://github.com/sneat-co/sneat-libs/commit/faf690e))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.4 (2026-08-27)

### 🩹 Fixes

- Avoid Ionic root barrels on Sneat.app bootstrap paths ([8fc7c2f](https://github.com/sneat-co/sneat-libs/commit/8fc7c2f))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.3 (2026-08-27)

### 🩹 Fixes

- Defer Firebase session startup and allow local subdomains ([d10da56](https://github.com/sneat-co/sneat-libs/commit/d10da56))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.2 (2026-08-26)

### 🩹 Fixes

- fix: correct swapped logError(e, message) arguments so server error details reach the user ([cb555cf](https://github.com/sneat-co/sneat-libs/commit/cb555cf))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 5

## 0.27.1 (2026-08-26)

### 🚀 Features

- port EventHappening contract (event-happening.ts + happening.ts pricing/planned-slot additions) from the abandoned ext-calendarius 0.24.1 lineage ([e99040f](https://github.com/sneat-co/sneat-libs/commit/e99040f))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.27.0 (2026-08-25)

### ⚠️  Breaking Changes

- remove @angular/fire entirely: breaking removal of getAngularFireProviders/provideFireApp/redirectToLoginIfNotSignedIn/canLoad and the @angular/fire DI tokens ([9d95894](https://github.com/sneat-co/sneat-libs/commit/9d95894))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Fable 5

## 0.26.6 (2026-08-25)

### 🩹 Fixes

- **testing:** run shared test harness zoneless, drop zone.js ([c9eaf8e](https://github.com/sneat-co/sneat-libs/commit/c9eaf8e))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.26.5 (2026-08-25)

### 🚀 Features

- **app-auth,auth-core:** add @angular/fire-free Firebase providers and auth guard ([a292975](https://github.com/sneat-co/sneat-libs/commit/a292975))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Fable 5

## 0.26.4 (2026-08-24)

### 🩹 Fixes

- align capacitor peers with supported v8 ([cb3028e](https://github.com/sneat-co/sneat-libs/commit/cb3028e))
- align Capacitor peers with stable 8 line ([693bb40](https://github.com/sneat-co/sneat-libs/commit/693bb40))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok

## 0.26.3 (2026-08-24)

### 🩹 Fixes

- **auth:** resolve current Firebase token per request ([#54](https://github.com/sneat-co/sneat-libs/pull/54))
- **demo:** enable zoneless demo bootstrap ([b238798](https://github.com/sneat-co/sneat-libs/commit/b238798))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok

## 0.26.2 (2026-08-24)

### 🚀 Features

- **app:** enable zoneless standard providers ([ac234cd](https://github.com/sneat-co/sneat-libs/commit/ac234cd))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.26.1 (2026-08-24)

### 🚀 Features

- migrate libraries to Ionic Framework 9 and Angular 22 ([cfcd230](https://github.com/sneat-co/sneat-libs/commit/cfcd230))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.26.0 (2026-08-20)

### 🚀 Features

- **core:** add 'community-center' space type (NoticeBoard.cc) ([#46](https://github.com/sneat-co/sneat-libs/pull/46))

### 🩹 Fixes

- **app:** default authDomain to shared auth.sneat.co (fixes Google sign-in on Cloudflare) ([#47](https://github.com/sneat-co/sneat-libs/pull/47))
- **auth-ui:** show a spinner while authenticating instead of flashing the form ([#48](https://github.com/sneat-co/sneat-libs/pull/48))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8

## 0.25.0 (2026-08-15)

### 🚀 Features

- **app:** split public and authenticated bootstrap ([4e9b7f7](https://github.com/sneat-co/sneat-libs/commit/4e9b7f7))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.24.0 (2026-07-28)

### 🚀 Features

- **core:** introduce SpaceType 'personal' for personal/home spaces ([acd5961](https://github.com/sneat-co/sneat-libs/commit/acd5961))
- **core:** support Circleus group spaces ([#39](https://github.com/sneat-co/sneat-libs/pull/39))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8

## 0.23.0 (2026-07-14)

### 🚀 Features

- **core:** register motorius + yachtius as first-party SneatApp literals ([bfdb7d4](https://github.com/sneat-co/sneat-libs/commit/bfdb7d4))

### 🩹 Fixes

- stop calendar listeners when spaces clear ([e5a0c62](https://github.com/sneat-co/sneat-libs/commit/e5a0c62))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8 (1M context)

## 0.22.1 (2026-07-12)

This was a version bump only, there were no code changes.

## 0.22.0 (2026-07-07)

### 🚀 Features

- **space-services:** add spaceHomeRedirectGuard(page) factory ([e634507](https://github.com/sneat-co/sneat-libs/commit/e634507))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8 (1M context)

## 0.21.1 (2026-07-06)

### 🩹 Fixes

- **components:** ship src/assets in the published package (countries.json) ([#35](https://github.com/sneat-co/sneat-libs/pull/35))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8

## 0.21.0 (2026-07-06)

### 🚀 Features

- **api:** repoint ecosystem API base URL to api.sneat.cloud ([#34](https://github.com/sneat-co/sneat-libs/pull/34))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8

## 0.20.0 (2026-07-05)

### 🚀 Features

- **api:** repoint ecosystem API base URL to api.sneat.co (Cloud Run) ([#33](https://github.com/sneat-co/sneat-libs/pull/33))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8

## 0.19.0 (2026-07-04)

### 🚀 Features

- **space-components:** add Sizes space-menu entry + reconcile sizechart app id to sizeus ([#31](https://github.com/sneat-co/sneat-libs/pull/31), [#3444](https://github.com/sneat-co/sneat-libs/issues/3444))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8 (1M context)

## 0.18.0 (2026-07-01)

### 🚀 Features

- **space-services:** add spaceHomeRedirectGuard(page) factory ([#30](https://github.com/sneat-co/sneat-libs/pull/30))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8 (1M context)

## 0.17.0 (2026-07-01)

### 🚀 Features

- **core:** add isReservedPublicPath + root-mount routing standard ([#28](https://github.com/sneat-co/sneat-libs/pull/28))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8 (1M context)

## 0.16.0 (2026-07-01)

### 🚀 Features

- **components:** sneat-country-input inline-list mode + loader error/retry ([#27](https://github.com/sneat-co/sneat-libs/pull/27))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8 (1M context)

## 0.15.2 (2026-06-30)

### 🚀 Features

- **calendarius-contract:** add 'event' HappeningKind + IHappeningBase.ext ([#23](https://github.com/sneat-co/sneat-libs/pull/23))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8

## 0.15.1 (2026-06-29)

### 🚀 Features

- **libs-demo:** scaffold demo app + Playwright e2e for library components ([98c6b2e](https://github.com/sneat-co/sneat-libs/commit/98c6b2e))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.15.0 (2026-06-29)

### 🚀 Features

- **dto:** spaceless system namespace for global extension records ([2556fb7](https://github.com/sneat-co/sneat-libs/commit/2556fb7))

### ❤️ Thank You

- Alexander Trakhimeno
- Claude Opus 4.8

## 0.14.0 (2026-06-25)

### 🚀 Features

- **app:** treat any *.localhost host as localhost for emulator selection ([70b4688](https://github.com/sneat-co/sneat-libs/commit/70b4688))
- **auth-ui:** show sign-in reason heading + detail on the login page ([ca210f3](https://github.com/sneat-co/sneat-libs/commit/ca210f3))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8 (1M context)

## 0.13.1 (2026-06-25)

### 🩹 Fixes

- **auth-core:** make login return-path base-href aware ([#20](https://github.com/sneat-co/sneat-libs/pull/20))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8 (1M context)

## 0.13.0 (2026-06-25)

### 🚀 Features

- **core:** open SneatApp union to accept any appId ([#18](https://github.com/sneat-co/sneat-libs/pull/18))
- **libs-demo:** scaffold demo app + Playwright e2e for library components ([faeeadf](https://github.com/sneat-co/sneat-libs/commit/faeeadf))

### 🩹 Fixes

- **release:** exclude non-publishable demo apps from nx release ([#19](https://github.com/sneat-co/sneat-libs/pull/19))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8
- Claude Opus 4.8 (1M context)

## 0.12.1 (2026-06-20)

This was a version bump only, there were no code changes.

## 0.12.0 (2026-06-20)

### 🚀 Features

- **calendarius:** scaffold extension-calendarius contract/shared/internal libs (Task 1) ([da21b70](https://github.com/sneat-co/sneat-libs/commit/da21b70))
- **calendarius:** contract cutover — types + SCHEDULE_NAV_SERVICE token (Task 2) ([9f21da0](https://github.com/sneat-co/sneat-libs/commit/9f21da0))
- **calendarius:** internal cutover — services/pages + token providers (Task 3) ([6cfde5b](https://github.com/sneat-co/sneat-libs/commit/6cfde5b))
- **calendarius:** shared cutover — relocate to shared-tier lib (Task 4) ([3e867b4](https://github.com/sneat-co/sneat-libs/commit/3e867b4))
- **calendarius:** rename shared lib to clean name + final verify (Tasks 6,7) ([ee6373b](https://github.com/sneat-co/sneat-libs/commit/ee6373b))
- **contactus:** scaffold extension-contactus contract/shared/internal libs (Task 2) ([272d667](https://github.com/sneat-co/sneat-libs/commit/272d667))
- **contactus:** contract cutover — move types + define service tokens (Task 3) ([f1e2847](https://github.com/sneat-co/sneat-libs/commit/f1e2847))
- **contactus:** internal cutover — services to -internal via contract tokens (Task 4) ([80d215a](https://github.com/sneat-co/sneat-libs/commit/80d215a))
- **contactus:** shared cutover — relocate to extension-contactus-shared (Task 5) ([fed01aa](https://github.com/sneat-co/sneat-libs/commit/fed01aa))
- **logging:** shared ChunkLoadErrorHandler reused by all apps ([#11](https://github.com/sneat-co/sneat-libs/pull/11))
- **nx:** tag projects + extension-library tier boundary matrix (Task 1) ([7fbf268](https://github.com/sneat-co/sneat-libs/commit/7fbf268))
- **nx:** flip boundary matrix to error + document bootstrap wiring (Task 6) ([6dfc753](https://github.com/sneat-co/sneat-libs/commit/6dfc753))
- **nx:** remove ext:calendarius transitional boundary allowance (Task 5) ([f331b7a](https://github.com/sneat-co/sneat-libs/commit/f331b7a))

### 🩹 Fixes

- **release:** use fixed versioning with v{version} tag pattern ([7cfb518](https://github.com/sneat-co/sneat-libs/commit/7cfb518))

### ❤️ Thank You

- Alexander Trakhimenok @trakhimenok
- Claude Opus 4.8

## 0.11.0 (2026-06-19)

### 🚀 Features

- **space-components:** add Eventus item to space menu ([ea0093f](https://github.com/sneat-co/sneat-libs/commit/ea0093f))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.10.0 (2026-06-19)

### 🚀 Features

- **core:** add 'eventus' to SneatApp union ([67fb9c8](https://github.com/sneat-co/sneat-libs/commit/67fb9c8))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.9.1 (2026-06-18)

### 🩹 Fixes

- **auth-ui:** provide UserRequiredFieldsService in root (NG0201 on landing pages) ([b90a11c](https://github.com/sneat-co/sneat-libs/commit/b90a11c))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.9.0 (2026-06-18)

### 🚀 Features

- **app,core:** default authDomain to current origin (same-origin auth) ([6c81dfc](https://github.com/sneat-co/sneat-libs/commit/6c81dfc))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.8.0 (2026-06-18)

### 🚀 Features

- **app:** fail-safe runtime env selection to prevent emulator-in-prod ([196bed4](https://github.com/sneat-co/sneat-libs/commit/196bed4))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.7.0 (2026-06-17)

### 🚀 Features

- **app,space:** declarative TitleStrategy + consolidate spaces card onto list ([78260d3](https://github.com/sneat-co/sneat-libs/commit/78260d3))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.6.1 (2026-06-17)

### 🩹 Fixes

- **space-components:** make SpacesCardComponent signal-based so it repaints on record load ([eb9af75](https://github.com/sneat-co/sneat-libs/commit/eb9af75))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.6.0 (2026-06-17)

### 🚀 Features

- **auth-ui:** show "already signed in as X" panel on login page ([7ee7979](https://github.com/sneat-co/sneat-libs/commit/7ee7979))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.5.4 (2026-06-17)

### 🚀 Features

- **auth:** add signInMethod (popup|redirect) to environment config ([e5af38a](https://github.com/sneat-co/sneat-libs/commit/e5af38a))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.5.3 (2026-06-17)

### 🩹 Fixes

- **app:** complete pending signInWithRedirect at startup ([eed04ba](https://github.com/sneat-co/sneat-libs/commit/eed04ba))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.5.2 (2026-06-16)

### 🩹 Fixes

- **app:** forget current space when an authenticated user leaves spaces ([f09a3c2](https://github.com/sneat-co/sneat-libs/commit/f09a3c2))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.5.1 (2026-06-16)

### 🩹 Fixes

- **auth-ui:** restore current space after login ([47fe63a](https://github.com/sneat-co/sneat-libs/commit/47fe63a))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Opus 4.8

## 0.4.0 (2026-04-08)

This was a version bump only, there were no code changes.

## 0.3.0 (2026-03-04)

### 🚀 Features

- add wizard, contactus-internal, ext-calendarius-shared, ext-calendarius-main libs ([47d6e46](https://github.com/sneat-co/sneat-libs/commit/47d6e46))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Sonnet 4.6

## 0.2.0 (2026-03-04)

### 🚀 Features

- add 7 new @sneat/* libs (assetus, calendarius, contactus-services, app, space-components, contactus-shared) ([ea491d9](https://github.com/sneat-co/sneat-libs/commit/ea491d9))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Sonnet 4.6

## 0.1.6 (2026-03-04)

### 🩹 Fixes

- e2e verify fixed CI release pipeline publishes correct dist ([1fb0575](https://github.com/sneat-co/sneat-libs/commit/1fb0575))
- **ci:** remove pre-build step that caused stale cache during release ([7c4267c](https://github.com/sneat-co/sneat-libs/commit/7c4267c))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.1.5 (2026-03-04)

### 🩹 Fixes

- trigger e2e publish verification ([4c13df9](https://github.com/sneat-co/sneat-libs/commit/4c13df9))
- trigger e2e publish verification ([8236ae4](https://github.com/sneat-co/sneat-libs/commit/8236ae4))

### ❤️ Thank You

- Alexander Trakhimenok

## 0.1.4 (2026-03-03)

### 🩹 Fixes

- **build:** use partial compilation mode for publishable libs ([9cfee0f](https://github.com/sneat-co/sneat-libs/commit/9cfee0f))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Sonnet 4.6

## 0.1.3 (2026-03-03)

### 🩹 Fixes

- **release:** pull --rebase before push to avoid race with concurrent commits ([6abd4d4](https://github.com/sneat-co/sneat-libs/commit/6abd4d4))
- **release:** publish from dist/, add scss assets to components ([4c2bf19](https://github.com/sneat-co/sneat-libs/commit/4c2bf19))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Sonnet 4.6

## 0.1.2 (2026-03-03)

### 🩹 Fixes

- **logging:** rename anaylytics directory to analytics (typo fix) ([86fcf2f](https://github.com/sneat-co/sneat-libs/commit/86fcf2f))
- **release:** split release steps so git push precedes npm publish ([e405df2](https://github.com/sneat-co/sneat-libs/commit/e405df2))
- **release:** use --skip-publish to ensure git push before npm publish ([0bcfb45](https://github.com/sneat-co/sneat-libs/commit/0bcfb45))
- **release:** --yes and --skip-publish are mutually exclusive, drop --yes ([e3f750a](https://github.com/sneat-co/sneat-libs/commit/e3f750a))
- **release:** configure git push so version tags are pushed after release ([ef79e2a](https://github.com/sneat-co/sneat-libs/commit/ef79e2a))
- **release:** add --git-push flag so version tag is pushed to GitHub ([e90c7c5](https://github.com/sneat-co/sneat-libs/commit/e90c7c5))
- **release:** replace --git-push flag with explicit git push step ([4bf80d1](https://github.com/sneat-co/sneat-libs/commit/4bf80d1))

### ❤️ Thank You

- Alexander Trakhimenok
- Claude Sonnet 4.6

---
__default__: patch
---

auth-core, auth-ui: an email sign-up sends one `init_user_record` request, not two. The sign-up form starts the attempt with `SneatUserService.expectEmailSignUp` before it creates the account, then reports the new uid (`accountCreated`) once the API has its token, or withdraws the attempt if creation failed. Until then the service holds the init of an account with that email, for at most the readiness timeout, after which it fails and offers Retry rather than send without the account's token. It then sends the form's request (names and Space) in place of the minimal one, keeps the bounded readiness wait, and sends the same request again on Retry. auth-ui needs this auth-core release: the release preparation raises auth-ui's `@sneat/auth-core` peer minimum to this version.

auth-core: an `init_user_record` request that never answers is now bounded too. After `userRecordReadinessTimeoutMs` without a reply the service cancels it and marks the record failed, so Retry appears; a reply in time hands over to the existing readiness wait.

api-public, auth-core, auth-ui: the API token the email sign-up form sets no longer outlives its account. `SneatApiService.setApiAuthToken(token, uid?)` tags the token with its account, and `clearApiAuthTokenUnlessFor(uid?)` drops a tagged token once another account, or none, is signed in; `SneatUserService` calls it on sign-out and identity changes. A token set without a uid, and any token an API auth adapter resolves, is left alone. auth-core and auth-ui need this api-public release, since an older API client ignores the uid tag: the release preparation raises their `@sneat/api` peer minimum, and `@sneat/api`'s `@sneat/api-public` peer minimum, to this version.

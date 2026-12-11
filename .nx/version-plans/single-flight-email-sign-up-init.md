---
__default__: patch
---

auth-core, auth-ui: an email sign-up sends one `init_user_record` request, not two. The sign-up form starts the attempt with `SneatUserService.expectEmailSignUp` before it creates the account, then reports the new uid (`accountCreated`) once the API has its token, or withdraws the attempt if creation failed. Until then the service holds the init of an account with that email. It then sends the form's request (names and Space) in place of the minimal one, keeps the bounded readiness wait, and sends the same request again on Retry. auth-ui needs this auth-core release: the release preparation raises auth-ui's `@sneat/auth-core` peer minimum to this version.

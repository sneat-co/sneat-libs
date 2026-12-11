---
__default__: patch
---

auth-core, auth-ui: an email sign-up sends one `init_user_record` request, not two. The sign-up form hands its request (names and Space) to `SneatUserService.expectEmailSignUp` before it creates the account, and stops sending its own. The service sends that request when the new account's record is missing, applies the same bounded readiness wait as before, and sends the same request again on Retry. auth-ui now needs this auth-core release.

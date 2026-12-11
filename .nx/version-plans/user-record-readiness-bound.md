---
__default__: patch
---

auth-core: a new account no longer hangs on "Preparing your account…" when the user-record listener misses the record. If the record hasn't arrived 5 seconds after `init_user_record` succeeds, `SneatUserService` reads it directly and becomes ready. If the record still isn't there it fails, and Retry initializes again.

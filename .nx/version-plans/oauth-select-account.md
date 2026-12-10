---
__default__: patch
---

auth-core: web sign-in with Google, Microsoft and GitHub (and native Microsoft sign-in) always shows the provider's account chooser (`prompt: select_account`), so Sneat apps on different origins don't silently reuse the last account.

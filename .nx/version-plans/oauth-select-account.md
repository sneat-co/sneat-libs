---
__default__: patch
---

auth-core: Google, Microsoft and GitHub sign-in always show the provider's account chooser (`prompt: select_account`), so Sneat apps on different origins don't silently reuse the last account.

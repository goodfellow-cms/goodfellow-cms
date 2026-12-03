---
"@goodfellow-cms/core": patch
---

Builds now name the Goodfellow release they were built with in `goodfellow-build.json` rather than `0.0.0`, and `goodfellow broker add` fetches the token broker's page from the release it belongs to rather than from `0.0.0`. Goodfellow's code for Node had been leaving the version out.

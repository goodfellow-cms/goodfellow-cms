---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

Sites' overrides now take minimatch 11.0.25, which fixes GHSA-p9q2-3w37-w9wr, for both of the packages sigstore brings that use it. Updates move older sites to it.

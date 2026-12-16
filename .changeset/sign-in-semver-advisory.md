---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

Sites install semver 7.8.6 or later with sharp, which fixes GHSA-rfgr-cjwv-66j6: new sites get the override, and `goodfellow update` adds it to existing sites' `package.json`. The sign-in service's Deploy to Cloudflare copy gets the same override, with semver 7.8.6 in its lockfile.

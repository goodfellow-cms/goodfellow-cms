---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

On GitHub Pages, a publish that doesn't change the site's packages no longer installs them again, which typically saves about 4 seconds. A new workflow, `packages.yml`, keeps a copy without running any of the site's code, and builds take no other. This comes with new sites' setup files. For an existing site, a developer can copy the starter's `.github/workflows/deploy.yml` and `packages.yml`.

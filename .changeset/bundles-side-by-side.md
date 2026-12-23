---
"goodfellow": patch
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

Publishing is faster. `goodfellow build` makes the site's, the editor's, and plugins' bundles at once rather than one after another, and looks for each time zone's clock changes once rather than for every event. GitHub Pages workflows for new sites notice sooner that a publish is live. Existing sites can copy the `reporting_interval` and `error_count` lines at the end of the starter's `.github/workflows/deploy.yml`.

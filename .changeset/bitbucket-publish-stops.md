---
"@goodfellow-cms/core": patch
---

Bitbucket sites' publish steps stop at the first command that fails, as the lockfile step already did, rather than going on to push. Sites made before this release can copy the `set -e` line at the start of each publish step's script from a new site's `bitbucket-pipelines.yml` (see [Bringing setup files up to date](https://goodfellowcms.com/docs/upgrading#bringing-setup-files-up-to-date)).

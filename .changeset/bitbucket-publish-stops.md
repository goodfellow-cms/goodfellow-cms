---
"@goodfellow-cms/core": patch
---

Bitbucket sites' publish steps, and the step that leaves a plugin task's answer, stop at the first command that fails rather than going on to push. Sites made before this release can copy the `set -e` line at the start of each of those steps' scripts from a new site's `bitbucket-pipelines.yml` (see [Bringing setup files up to date](https://goodfellowcms.com/docs/upgrading#bringing-setup-files-up-to-date)).

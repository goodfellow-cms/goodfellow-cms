---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

GitLab's publish job and plugin task jobs now start from a fresh clone of the project every time, rather than a folder an earlier job may have used on the same runner. The publish job also gives git a home folder of its own and runs no git hooks when it commits and pushes. New sites get these settings from the starters; an existing site's `.gitlab-ci.yml` picks them up when it's next updated from the admin panel, or you can add `variables: { GIT_STRATEGY: clone }` to its `goodfellow-publish` and plugin task jobs yourself.

---
"@goodfellow-cms/core": patch
"@goodfellow-cms/next": patch
---

The jobs that publish nightly updates check what each file an update may change says, not only which files changed: in `package.json` only Goodfellow's and Puck's versions and plain overrides, in `package-lock.json` only each package's own tarball from npm, and the Next.js starter's admin pages and `vercel.json` only as the release the update installs writes them, which `@goodfellow-cms/next` now lists in `dist/site-files.json`. The plugin task workflow passes the task's description and answer between delimiters made for each step, and GitLab's publish job checks the server's SSH host key against `GOODFELLOW_SSH_KNOWN_HOSTS` where a project sets it. Copy the starters' `deploy.yml`, `plugin-task.yml`, and `.gitlab-ci.yml` to bring an existing site's setup up to date.

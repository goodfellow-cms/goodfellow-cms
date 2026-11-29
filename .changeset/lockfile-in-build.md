---
"@goodfellow-cms/core": minor
"@goodfellow-cms/github": patch
---

The starters' GitHub Pages workflows check `package-lock.json` in the build job itself, before any of the site's code runs, so a publish that doesn't change the site's packages no longer waits for a job of its own before the build. Where the lockfile is out of date, the build stops there, and the `lockfile` and `publish-lockfile` jobs write and publish it, then `build-lockfile` builds the site with it, as before. The update job checks the lockfile itself and waits for the next night while it's out of date, which the Updates screen reads as no update having run. Existing sites keep their workflows until a developer copies the starter's.

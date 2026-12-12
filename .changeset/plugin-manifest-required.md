---
"@goodfellow-cms/core": minor
"goodfellow": minor
---

Every plugin with tasks now needs a `goodfellow-plugin.json`, a plugin of the site's own (`./…`) included, beside its task's module or in the nearest folder above it, written with `pluginManifest()`. The task runner holds a plugin to what that file declares, read from the site's files rather than the description the site's code wrote, and doesn't run a plugin without one, whatever `plugins/installed/installed.json` approved. Add one to each plugin of your site's own that has tasks before updating.

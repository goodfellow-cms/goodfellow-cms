---
"@goodfellow-cms/core": patch
---

A site's lockfile job, where a plugin was installed early, fails rather than write the lockfile when the plugin's release brings another package's release less than three days old, as anything an install adds has to be.

---
"@goodfellow-cms/core": patch
---

A site's lockfile job, where a plugin was installed early, fails rather than write the lockfile when the plugin's release brings another package's release from npm's registry less than three days old, as anything an install adds has to be, or when the registry can't say how old it is, and leaves the lockfile as it was. A package npm's lockfile names without where it came from, as it does when `omit-lockfile-registry-resolved` is set, counts as one from npm's registry.

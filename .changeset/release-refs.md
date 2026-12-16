---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

Automatic updates install only Goodfellow releases built by its release workflow on master, and a plugin or theme installed early must have been built from the same branch as the release the site had, or from a tag of the same form where that was, and the admin panel offers only those. The sign-in service's weekly update takes only releases built on master too.

---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
"@goodfellow-cms/admin": patch
---

Automatic updates install only Goodfellow releases built by its release workflow on master, and a plugin or theme installed early must have been built from the same branch as the release the site had, or from a tag of the same form where that was, and the admin panel offers only those, asking npm again where a site's record of the release it had doesn't say which branch or tag that was built from. The sign-in service's weekly update takes only releases built on master too.

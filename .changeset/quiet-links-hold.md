---
"@goodfellow-cms/core": patch
"@goodfellow-cms/gitlab": patch
"@goodfellow-cms/admin": patch
"@goodfellow-cms/broker": patch
---

Fixes to Markdown export and import, to what the token broker asks about before publishing, and to turning on updates on GitLab, which now says when another protected branch or tag needs its settings changed first.

Updating a site moves domutils, which Goodfellow reads HTML with, to its fixed release.

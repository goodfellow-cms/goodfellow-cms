---
"@goodfellow-cms/core": patch
"@goodfellow-cms/gitlab": patch
"@goodfellow-cms/admin": patch
---

When a save on GitLab lands on top of someone else's newer change and GitLab won't revert it, the admin panel now says so and asks the editor to reload the page and check the site's history, on full-stack sites too, rather than saying to try again.

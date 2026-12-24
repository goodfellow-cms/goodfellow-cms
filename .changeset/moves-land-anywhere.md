---
"@goodfellow-cms/core": patch
"@goodfellow-cms/github": patch
"@goodfellow-cms/admin": patch
"@goodfellow-cms/broker": patch
"@goodfellow-cms/mcp": patch
---

Claude can publish a draft in which it moved a page to an address the site already had, such as a new About page in place of the old one. Moving a page without a redirect from its old address also takes away a redirect from its new one.

On GitHub, a site whose own workflow uploads it to another host shows as up to date once the workflow has run, and the admin panel stops asking about a rebuild that hasn't finished after 20 minutes.

The token broker asks its questions one at a time.

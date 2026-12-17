---
"@goodfellow-cms/core": patch
"@goodfellow-cms/admin": patch
---

The WordPress export writes pages and items for members only as private pages and posts, which only the WordPress site's editors and administrators can read once it's imported (or as drafts while they wait to be shown), and says that the file itself holds their text; it leaves menu links to pages and posts that aren't published out, whatever follows the address after `#` or `?`, and lists them in its notes, in the admin panel and on the command line.

---
"@goodfellow-cms/core": patch
"@goodfellow-cms/admin": patch
---

Imports take time in step with what they import, and stop at sizes far past real content:

- **Reading a WordPress site by its address** gives up on any one answer over 32 MB or slower than a minute, saying the site couldn't be read, on a later page of a list as on the first.
- **The admin panel's WordPress import** leaves a media file over 50 MB, or one that takes more than a minute to download, where it is, as it does media the site won't let a browser copy.
- **Synced patterns that place each other** are put in place at most 500 times in one page or post; the rest are left out and the import lists them.
- **WordPress's block comments, menus and Markdown files** are read in one pass however they're arranged, where some arrangements used to take minutes. A Markdown link's text over 1,000 characters, or a reference's label over 999, is left as it was rather than given its new address.

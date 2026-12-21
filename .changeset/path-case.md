---
"@goodfellow-cms/core": patch
"@goodfellow-cms/mcp": patch
"@goodfellow-cms/admin": patch
---

Paths of owners' files, and of the files a site import keeps as the site has them, are now matched in any spelling Windows and macOS read as the same file: letter case, letters that fold to the same one, characters macOS passes over, a Windows file stream after `:`, and trailing dots and spaces; a part that may be a Windows short name, such as `CONTEN~1`, is taken as an owners' file. A site import lists the files it leaves out because they spell one of Goodfellow's content folders or files another way, and replacing or taking a collection keeps the site's own copy of each item where it still loads with the collection's settings the import writes.

---
"@goodfellow-cms/core": patch
---

Builds check pages' accessibility on several worker threads where there are enough pages to check, one for every few pages and one per processor, so a build that checks every page, as after a change to the menu, header, or footer, takes about half as long on four processors. It finds the same as before.

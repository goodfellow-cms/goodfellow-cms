---
"@goodfellow-cms/core": patch
"@goodfellow-cms/admin": patch
---

Plugin tasks started through a full-stack site's server are told who asked, with their role and the limits the site's permissions set them, and plugin server modules are told those limits too. Where the site's permissions can't be read, an editor's limits allow nothing. A task's input can't be an object whose only key is `goodfellowServer`, which Goodfellow keeps for itself.

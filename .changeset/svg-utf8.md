---
"@goodfellow-cms/core": patch
---

SVGs saved through a server are read as UTF-8 only: a file whose bytes aren't UTF-8, or whose XML declaration names
another encoding, is refused, as is an animation of an attribute named with any prefix whose name is `href` or starts
with `on`, which cleaning in the admin panel takes out too.

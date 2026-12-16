---
"@goodfellow-cms/core": patch
---

On a site that asks visitors before loading other sites' content, a head link now waits for their agreement when any copy of its `href`, or any address in its `imagesrcset`, is on another site, as does a `meta` refresh named by any copy of `http-equiv`. A theme's CSS read for what it loads now reads a function whose name only ends in `url`, such as `xurl(`, as that function, so what it holds is listed too, and a theme color may use only color functions, such as `rgb()` or `color-mix()`, inside one another.

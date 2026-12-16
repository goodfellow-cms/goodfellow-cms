---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

A few readers now stop early on input far bigger or deeper than real content, rather than taking a long time over it:

- **Markdown front matter** with more than 100 YAML anchors (`&`) and aliases (`*`) isn't read: an entry says its front matter can't be read, and the Markdown import lists the file as one whose front matter it couldn't read.
- **SVGs** whose elements nest more than 256 deep aren't taken as clean, so a server refuses them in the media library, as it does other SVGs that skipped the admin panel's cleaning.
- **The sign-in worker** reads no more than 64 KiB of a request's body, answering 413 past that.
- **The company example's Stripe webhook**, which full-stack sites start from, reads no more than 4 MiB of an event, answering 413 past that.
- **`boundedText()`**, from `@goodfellow-cms/core/server`, reads a request's or an answer's text no further than a limit, and lets go of a body that says it's larger without reading it. The sign-in worker and the company example both use it.

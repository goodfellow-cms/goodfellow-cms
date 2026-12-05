---
"@goodfellow-cms/core": minor
"@goodfellow-cms/blocks": minor
"@goodfellow-cms/admin": minor
---

Highlighted code blocks now adjust low-contrast syntax tokens in Oklab so every token meets WCAG's 4.5:1 minimum against its background (whether the code theme's own background or the site's `--muted` panel color), powered by `ensureContrast()` in `@goodfellow-cms/core`. In the admin panel, **Site Settings → Colors & fonts** adds a collapsible **Preview code colors** example block, and dark-mode sites get a dedicated Light/Dark preview switch on previews and in the editor's toolbar so previews can be toggled independently of the admin panel's own dark mode.

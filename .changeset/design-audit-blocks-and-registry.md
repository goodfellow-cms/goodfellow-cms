---
"@goodfellow-cms/core": patch
"@goodfellow-cms/react": patch
"@goodfellow-cms/blocks": patch
"@goodfellow-cms/registry": patch
---

Polish the default theme tokens, built-in blocks, and registry blocks from a frontend design audit.

- Separate default dark-mode `muted` (`#171717`), `secondary`/`accent` (`#262626`), and `border` (`#3f3f46`) tokens so borders stay visible on muted surfaces, and give form fields a `field` color (`border-field`): the site's border color, made only as much darker or lighter as WCAG's 3:1 for controls needs against the background (`--gf-field`, from `themeToCss()`), leaving shadcn/ui's `input` color, which fills dark outline buttons and tabs, on the border color.
- Add zero-specificity global `:focus-visible` outlines, with a band of the background and a line of the foreground around the ring so focus shows whatever the ring's color, `prefers-reduced-motion` support, proportional `--radius-*` scaling for `--radius: 0`, and hover feedback on consent buttons in `@goodfellow-cms/react/theme.css`.
- Constrain `.gf-prose` reading measure (`--gf-prose-width: 68ch`), keeping centered and right-aligned text where it's aligned, fix first-child heading top margins, add list item spacing, and refine blockquote callouts in `@goodfellow-cms/blocks/styles.css`.
- Fix `useParts()` default-prop override traps on `Section`, `Heading`, `Text`, `Image`, `MediaText`, `Gallery`, and `Video`; fix `SiteBrand`'s `font-body` tagline class, `Calendar` month link accessible names (WCAG 2.5.3), `Code` copy button visibility on touch devices, `AnnouncementBar` touch target, empty `Image`/`MediaText` placeholders on live pages, keyboard scrolling on `Code`/`Table`, and `Pullquote`/button/input consistency.
- Fix `@goodfellow-cms/registry` layout, semantic, and accessibility issues: `shadcn-tabs` wrapping overflow, `shadcn-cards` empty-gap hacks and semantic `font-heading` titles, `shadcn-call-to-action` double vertical padding, `shadcn-notice` visual kinds and `role="note"`/`role="alert"` distinction, `shadcn-pricing` and `shadcn-testimonials` two-item grids and `tabular-nums`, `shadcn-carousel` empty-slide filtering and mobile button placement, `panel` dark-mode border, `slideshow-hero` focus rings, dot targets with hover over the whole target, and a pause for keyboard focus that a mouse click doesn't leave on, `social-links` touch targets, `logos` keyboard focus parity, and `withKeywords()` coverage across all registry blocks.

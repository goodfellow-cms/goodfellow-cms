---
"@goodfellow-cms/core": patch
"@goodfellow-cms/react": patch
"@goodfellow-cms/blocks": patch
"@goodfellow-cms/registry": patch
---

Pages show their pictures sooner, and phones download smaller ones:

- The picture at the top of a page loads at once, ahead of the page's others.
- Pictures in galleries, cards, lists, and beside text download at the size they're shown, not the page's whole width. So does a Section's background image, which phones got at its full size before.
- Uploaded MP4 and WebM videos keep their space on the page as it loads, so what's under them doesn't move.
- The Slideshow with quick links and the Image carousel load the pictures they aren't showing yet after everything else. Sites get this by updating the block on the Blocks screen.

An uploaded video that plays on its own waits to be played for visitors whose device asks for less motion.

A Section whose style, or the theme's for every Section, has a class that places its background, such as `bg-fixed`, looks as it did. Custom CSS that changes the background image of `.gf-section` can style `.gf-section-image` instead. Which part of it stays in view comes from the Section's "Keep in view" setting or the picture's focal point in the media library, and where either is set, CSS only changes that with `!important`.

For blocks of your own, `SiteImage` handles `loading="lazy"` and `sizes` better, and `withLeadImage()` says which picture a block shows first.

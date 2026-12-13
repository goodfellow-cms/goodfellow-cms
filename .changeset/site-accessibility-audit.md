---
"@goodfellow-cms/core": patch
"@goodfellow-cms/react": patch
"@goodfellow-cms/blocks": patch
"@goodfellow-cms/registry": patch
"@goodfellow-cms/admin": patch
---

Published sites work better with a keyboard and screen readers. Pages with a site header start with a **Skip to content** link, whose words owners can change for each language in Site Settings (**Skip link**). Form, newsletter and search fields, the Dark mode switch's track and focus rings now stand out at 3:1 or more against the page, unless a site's own CSS sets `--input` or `--ring`. Inside a Section set to the main color, links and muted text take the Section's text color. Search results, "no results" and a code block's **Copied** are announced. Wide code and tables can be focused to scroll. Gallery pictures without a description get a link name such as "Open image 2 of 5". Share and Donate links say they open a new tab. New forms explain the `*` and start lists on **Choose one**. Video captions are named by their language's name. In the registry, new Notices say their kind in words, Notice uses `role="note"`, Tabs panels show their focus outline, Carousel's button names can be translated, Hero can use a section heading, and Countdown has a Pause button, in the page's language for countdowns already on a site (English or Spanish). Forms and Notices already on a site look as they did, so a site in another language doesn't show English words that nobody wrote. New blocks' defaults are clearer: Button says where it goes, Collection list and Collection loop say "Nothing here yet." when empty, and Search's no-results message suggests what to try.

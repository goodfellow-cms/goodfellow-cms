---
"@goodfellow-cms/admin": patch
"@goodfellow-cms/core": patch
---

The admin panel is easier to use with a keyboard and a screen reader, and some of its words are clearer.

- **The page editor works without a mouse.** Enter or Space on a block in the list adds it after the chosen block (or at the end of the page), and each block in the list has an Add button. Enter or Space on a block on the page chooses it, and the chosen block's settings start with **Move up** and **Move down**. Puck's Blocks and Outline tabs can be reached with Tab, and blocks on the page are named by their kind, such as "Heading block".
- **Each screen names the browser tab**, such as "Pages · My site", and moving to another screen puts focus on its heading.
- **Messages that come and go**, such as "Published." and a copied file address, are read by screen readers from one live region that's always on the page.
- **Fields and their borders are easier to see**: input borders now meet 3:1 against the page in light and dark mode.
- **Small controls are bigger**: the help bubble's button, the media picker's check boxes, and tag remove buttons are at least 24 by 24 pixels. Escape hides a help bubble's words, which can now be pointed at without them closing.
- **Buttons say what they're for**: each media card's Copy, Replace, Details, and Delete name the file, links that open a new tab say so, and the site preview's frame names the page it shows.
- **Leaving unpublished changes asks in the admin panel's own dialog**, with **Leave and lose changes** and **Stay on this page** in place of the browser's OK and Cancel.
- **Publish errors say what went wrong**: a lost connection, an account that can't publish any more, or the host's limit on requests, each with its own next step.
- **Clearer words**: empty lists say how to add the first thing, errors that gave no next step now do, deletes say Site history can bring things back, and the same act has the same word everywhere (**Discard**, **New menu**, **New redirect**, **Remove**, **Save as synced block**). The Media screen's **Select files** is now **Select**, and the home page's row says why it can't be moved, scheduled, or deleted.

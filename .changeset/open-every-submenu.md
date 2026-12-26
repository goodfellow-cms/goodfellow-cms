---
"@goodfellow-cms/admin": patch
"@goodfellow-cms/core": patch
"@goodfellow-cms/react": patch
"@goodfellow-cms/blocks": patch
"@goodfellow-cms/registry": patch
---

Menus, calendars, and pictures work better on phones, from the keyboard, and with a screen reader:

- A menu's link that has a submenu has an arrow beside it, which opens the submenu on touch screens and from the keyboard. Escape closes it. The Menu block's settings have its name for screen readers. Submenus still open when the pointer is over their link, and no longer as Tab reaches it. Themes can style the arrow as `gf-menu-submenu-button`.
- A long menu behind a menu button scrolls, so all its links can be reached in a header that stays in view.
- Swiping moves between a Gallery's larger pictures on phones, and doesn't close them.
- Screen readers say a day's whole date in a calendar's month, not only its number.
- The Search box's results close as you tab past them, and screen readers hear how many pages were found, not only how many are listed.
- The notice that asks visitors about cookies scrolls where it's taller than the screen, so its buttons can be reached.
- A Section as tall as the whole screen fits a phone's, with the browser's bars showing.

For visitors whose device asks for less motion, only what moves is turned off, and colors and fades still change gently. A block of your own that moves something can add Tailwind's `motion-reduce:` classes, such as `motion-reduce:animate-none`, since themes no longer turn off every animation for those visitors.

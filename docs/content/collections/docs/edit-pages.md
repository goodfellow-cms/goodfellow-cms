---
version: 1
title: Edit pages
description: Create, edit, move, and delete pages in the admin panel's visual editor.
section: editors
order: 1
---

Open `/admin` on the site and sign in. The **Pages** screen lists every page with its address.

![The Pages screen of a parish's site, listing each page with its address, buttons to edit and view it, and a menu of its other actions](/screenshots/pages.png)

## Edit a page

Click **Edit** beside a page. The editor shows the page with the site's own header, footer, colors, and fonts, exactly as visitors will see it.

![The editor, with the blocks to add on the left, the home page in the middle and the page's settings on the right](/screenshots/editor.png)

- **Add a block** by dragging it from the list on the left onto the page. Each block has its own icon. Blocks are grouped: layout, text, buttons and forms, media, navigation, collections, and any [added to the site](/docs/add-blocks). The groups that fit what you're editing start open, such as navigation in the header and footer, and the rest open with a click. To find a block without looking through the groups, type in **Search blocks** at the top of the list: it finds blocks by their names and by other words for them, such as "divider", "columns", or "picture", and WordPress's names for its blocks, such as "Cover". Drag a block from what it finds as from the list; Escape shows the groups again. Without dragging, the **+** beside a block, or Enter on it, adds it just after the chosen block, or at the end of the page.
- **Change a block** by clicking it: its settings appear on the right. Text in headings and text blocks can also be typed straight onto the page.
- **Move a block** by dragging it, or by the handle in its toolbar, which is easier with a large block such as a section; or choose it and use **Move up** and **Move down** at the top of its settings. Remove it from its toolbar.
- **Undo and redo** with the buttons above the page, or Ctrl+Z and Ctrl+Shift+Z (see [Keyboard shortcuts](#keyboard-shortcuts)).
- **Phones and tablets:** **Tablet** and **Phone** above the page show it as wide as one, and **Full width** goes back.
- **Another editor:** where the site has a [plugin with a page editor of its own](/docs/plugins#a-page-editor-of-its-own), **Editor** above the page chooses it or the standard editor, and your browser remembers your choice. What you've changed so far comes with you when you switch. If the other editor can't keep something you changed, such as a block the site doesn't have, you're asked first, since switching would leave those changes behind.
- **Light or dark:** the admin panel follows your computer's setting. To choose for yourself, use the **Dark mode** switch at the top right; your browser remembers it. Switching it to what your computer shows follows your computer again.
- **The admin panel's language:** the admin panel is in English or Spanish, or [another language your site has its text in](/docs/languages#the-admin-panel-in-other-languages), whichever your browser asks for first, and the menu at the top right beside your account chooses for yourself; your browser remembers it. The editor, Puck's own controls, and the built-in blocks' settings follow it. It's separate from your site's languages: what you edit stays as it's written.
- **On a phone:** in narrow windows, the admin panel's links, **View site**, your account, and the language menu are under the menu button (☰) at the top right.
- **Style:** every block, and the page itself, has a **Style** setting for how it looks, which shows in the editor at once (see [A block's look](#a-blocks-look)).

Nothing changes on the live site until you **Publish**.

## Keyboard shortcuts

On a Mac, use ⌘ where these say Ctrl. Press **?** anywhere in the admin panel, outside a text box, to see them.

- **Ctrl+S** adds your changes to a [draft](/docs/publishing#drafts) in the editors for pages, items, the header and footer, collections' designs, and synced blocks, as **Add to draft** does, with the same checks. It never publishes, so an unfinished page doesn't go live by accident: publish the draft when it's ready.
- **Ctrl+Z** undoes, and **Ctrl+Shift+Z** or **Ctrl+Y** redoes, in the editors and in Site Settings. In a text box, they undo and redo your typing instead.
- **Ctrl+K** opens **Go to…**: type part of a page's, item's, collection's, or synced block's name, or a screen's, such as Media or Colors & fonts, then choose it with the arrow keys and Enter. Leaving a screen with unpublished changes asks first, as any link does.
- **?** lists these shortcuts.
- **Without a mouse:** Tab reaches the **Blocks** and **Outline** tabs, the blocks in the list, and the blocks on the page. Enter or Space on a block in the list adds it, and on a block on the page chooses it, so its settings, with **Move up** and **Move down**, appear on the right.

They work in the standard editor; a [plugin's page editor](/docs/plugins#a-page-editor-of-its-own) has its own.

## A block's look

Select a block, and its **Style** settings are at the end of its settings:

- **Text alignment:** left, centered, right, or justified. Blocks with an alignment setting of their own, such as Heading and Text, use theirs instead.
- **Text size:** from Extra small to Enormous, or your own size, such as `18px`.
- **Text color** and **Background color:** the site's theme colors, which follow the theme when it changes (and its dark colors, where the site has [dark mode](/docs/layout-and-settings#dark-mode)), or a color of your own. A note says when the text may be hard to read on the background.
- **Space inside** and **Space around:** the same on every side, or **Set each side** for each, in steps from 4px to 96px or your own size.
- **Rounded corners:** from Square to Round, the middle one being the theme's own rounding.
- **Hide on:** hides a block on **Phones** (narrower than 640px), **Tablets** (640px to 1023px) or **Computers** (1024px and wider), so a page can show something different on each, such as a short menu on phones and a longer one on computers. The page itself can't be hidden. To see the page as each size of screen does, choose a preview width above it; a block hidden at that width is still in the **Outline**, where you can choose it.
- **Other CSS classes:** any other [Tailwind](https://tailwindcss.com) classes, such as `shadow-lg` or `md:p-12`, and classes of your own that [Custom CSS](/docs/layout-and-settings#site-settings) styles.

**Back to the block's own look** clears them all. They're kept as Tailwind classes in the block's `className`, such as `text-center bg-muted p-6 rounded-lg` (and `max-sm:hidden`, `sm:max-lg:hidden` and `lg:hidden` for hiding it), and come after the block's own and its [theme parts'](/docs/layout-and-settings#blocks-parts), so they win. Blocks that change their own size at wider screens, as headings do, keep doing so there. The site's build turns the classes into CSS, as it does every class the site's content uses, and the site's [app](/docs/apps#how-blocks-differ-in-apps) turns them into the phone's styles.

## Create, move, and delete pages

**New page** is at the top of the Pages screen. **Duplicate**, **Change address**, and **Delete** are in each page's **More actions** menu (**⋯**), at the end of its row, with **Schedule** (see [Scheduled publishing](/docs/scheduling)).

- **New page** asks for a title and suggests an address from it, such as `/mass-times` for "Mass Times". Addresses use lowercase letters, numbers, and hyphens, and folders such as `/about/staff` are fine. An address can't end in `/index` or be inside `/admin`: `/about/index` would be stored as the file of `/about` itself. The new page isn't on the site yet: it's saved, so other editors see it, but visitors don't until it's published (see [Not published yet](#not-published-yet)).
- **Duplicate** makes a new page from a copy of one that's already there, with the same blocks and settings, so a page much like another needn't start from scratch. It suggests the title with "(copy)" after it, and an address beside the page it copies, which you can change. Like a new page, the copy isn't on the site until it's published, even if the page it copies is, and it isn't a translation of anything.
- **Change address** moves a page. Every link to it on the site, in menus, buttons, text, and items alike, changes to the new address in the same publish, and a [redirect](/docs/layout-and-settings#redirects) keeps the old address working for links from other websites.
- **Delete** removes a page. The home page can't be deleted, and a page other pages or menus link to can't be deleted until those links are changed (see [Site checks](/docs/publishing#site-checks)).


## Not published yet

New pages, copies made with **Duplicate**, and translations made with **Translate into** start out not published: they're saved with the site, so every editor sees them in the Pages screen, marked **Not published yet**, but builds leave them out, so visitors and search engines don't see them, and menus leave out links to them.

- **Publish** in the page's editor puts it on the site with your changes. **Add to draft** (and Ctrl+S) keeps it off the site, so you can work on it over several sessions.
- **Publish** beside it in the Pages screen puts it on the site as it is.
- A schedule still applies once it's published: a page that's published and scheduled is shown from its time.
- Links to it from other pages work only once it's published, as with a scheduled page.

## A page's settings

Click outside every block to see the page's own settings: its title (shown in the browser's tab and in search results), a description for search engines and link previews, an image for link previews and how large it shows, and whether search engines show it, follow its links, and show its text, with a preview of how links to it look when shared (see [Search engines and feeds](/docs/search-engines)).

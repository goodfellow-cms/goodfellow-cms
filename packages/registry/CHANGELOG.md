# @goodfellow-cms/registry

## 0.18.2

### Patch Changes

- d280280: Menus, calendars, and pictures work better on phones, from the keyboard, and with a screen reader:
  
  - A menu's link that has a submenu has an arrow beside it, which opens the submenu on touch screens and from the keyboard. Escape closes it. The Menu block's settings have its name for screen readers. Submenus still open when the pointer is over their link, and no longer as Tab reaches it. Themes can style the arrow as `gf-menu-submenu-button`.
  - A long menu behind a menu button scrolls, so all its links can be reached in a header that stays in view.
  - Swiping moves between a Gallery's larger pictures on phones, and doesn't close them.
  - Screen readers say a day's whole date in a calendar's month, not only its number.
  - The Search box's results close as you tab past them, and screen readers hear how many pages were found, not only how many are listed.
  - The notice that asks visitors about cookies scrolls where it's taller than the screen, so its buttons can be reached.
  - A Section as tall as the whole screen fits a phone's, with the browser's bars showing.
  
  For visitors whose device asks for less motion, only what moves is turned off, and colors and fades still change gently. A block of your own that moves something can add Tailwind's `motion-reduce:` classes, such as `motion-reduce:animate-none`, since themes no longer turn off every animation for those visitors.
- 1234490: Pages show their pictures sooner, and phones download smaller ones:
  
  - The picture at the top of a page loads at once, ahead of the page's others.
  - Pictures in galleries, cards, lists, and beside text download at the size they're shown, not the page's whole width. So does a Section's background image, which phones got at its full size before.
  - Uploaded MP4 and WebM videos keep their space on the page as it loads, so what's under them doesn't move.
  - The Slideshow with quick links and the Image carousel load the pictures they aren't showing yet after everything else. Sites get this by updating the block on the Blocks screen.
  
  An uploaded video that plays on its own waits to be played for visitors whose device asks for less motion.
  
  A Section whose style, or the theme's for every Section, has a class that places its background, such as `bg-fixed`, looks as it did. Custom CSS that changes the background image of `.gf-section` can style `.gf-section-image` instead. Which part of it stays in view comes from the Section's "Keep in view" setting or the picture's focal point in the media library, and where either is set, CSS only changes that with `!important`.
  
  For blocks of your own, `SiteImage` handles `loading="lazy"` and `sizes` better, and `withLeadImage()` says which picture a block shows first.

## 0.18.1

No changes in this release.

## 0.18.0

### Patch Changes

- 6b5ecf4: Polish the default theme tokens, built-in blocks, and registry blocks from a frontend design audit.
  
  - Separate default dark-mode `muted` (`#171717`), `secondary`/`accent` (`#262626`), and `border` (`#3f3f46`) tokens so borders stay visible on muted surfaces, and give form fields a `field` color (`border-field`): the site's border color, made only as much darker or lighter as WCAG's 3:1 for controls needs against the background (`--gf-field`, from `themeToCss()`), leaving shadcn/ui's `input` color, which fills dark outline buttons and tabs, on the border color.
  - Add zero-specificity global `:focus-visible` outlines, with a band of the background and a line of the foreground around the ring so focus shows whatever the ring's color, `prefers-reduced-motion` support, proportional `--radius-*` scaling for `--radius: 0`, and hover feedback on consent buttons in `@goodfellow-cms/react/theme.css`.
  - Constrain `.gf-prose` reading measure (`--gf-prose-width: 68ch`), keeping centered and right-aligned text where it's aligned, fix first-child heading top margins, add list item spacing, and refine blockquote callouts in `@goodfellow-cms/blocks/styles.css`.
  - Fix `useParts()` default-prop override traps on `Section`, `Heading`, `Text`, `Image`, `MediaText`, `Gallery`, and `Video`; fix `SiteBrand`'s `font-body` tagline class, `Calendar` month link accessible names (WCAG 2.5.3), `Code` copy button visibility on touch devices, `AnnouncementBar` touch target, empty `Image`/`MediaText` placeholders on live pages, keyboard scrolling on `Code`/`Table`, and `Pullquote`/button/input consistency.
  - Fix `@goodfellow-cms/registry` layout, semantic, and accessibility issues: `shadcn-tabs` wrapping overflow, `shadcn-cards` empty-gap hacks and semantic `font-heading` titles, `shadcn-call-to-action` double vertical padding, `shadcn-notice` visual kinds and `role="note"`/`role="alert"` distinction, `shadcn-pricing` and `shadcn-testimonials` two-item grids and `tabular-nums`, `shadcn-carousel` empty-slide filtering and mobile button placement, `panel` dark-mode border, `slideshow-hero` focus rings, dot targets with hover over the whole target, and a pause for keyboard focus that a mouse click doesn't leave on, `social-links` touch targets, `logos` keyboard focus parity, and `withKeywords()` coverage across all registry blocks.
- c80b0b3: Goodfellow uses Puck 0.24.3 (from 0.24.1), which includes Puck's fix for sanitizing richtext fallback HTML (`GHSA-39mc-c4jc-8q4q`), retains the selected item when switching viewports, fixes dragging in Firefox, keeps inline edits syncing after keyboard undo, avoids duplicate drawer items and nested interactive aria attributes in the outline, and fixes nested slot and `resolveFields` handling. Puck's `@puckeditor/cli` pin (`PUCK_CLI`) moves to `0.25.0-canary.8b6e0f33` (the release tagged `latest` when 0.24.3 was published), with the previous pin recorded in `EARLIER_SITE_OVERRIDES` so `goodfellow update` updates older sites' overrides while leaving any site-chosen pin alone.
- 488b514: Custom HTML used as written on a site that asks visitors first now reads its tags as browsers do, past comments, bogus comments, and a text area's or title's text, so a quote in a comment can no longer hide an event handler or an address after it. HTML a browser could read more than one way, or that leaves a comment, tag, or text element open, is made safe before it's held, so it can't hide the note, the button, and the rest of the page, and anything left that loads still waits.
- 76a3aea: Published sites work better with a keyboard and screen readers. Pages with a site header start with a **Skip to content** link, whose words owners can change for each language in Site Settings (**Skip link**). Form, newsletter and search fields, the Dark mode switch's track and focus rings now stand out at 3:1 or more against the page, unless a site's own CSS sets `--input` or `--ring`. Inside a Section set to the main color, links and muted text take the Section's text color. Search results, "no results" and a code block's **Copied** are announced. Wide code and tables can be focused to scroll. Gallery pictures without a description get a link name such as "Open image 2 of 5". Share and Donate links say they open a new tab. New forms explain the `*` and start lists on **Choose one**. Video captions are named by their language's name. In the registry, new Notices say their kind in words, Notice uses `role="note"`, Tabs panels show their focus outline, Carousel's button names can be translated, Hero can use a section heading, and Countdown has a Pause button, in the page's language for countdowns already on a site (English or Spanish). Forms and Notices already on a site look as they did, so a site in another language doesn't show English words that nobody wrote. New blocks' defaults are clearer: Button says where it goes, Collection list and Collection loop say "Nothing here yet." when empty, and Search's no-results message suggests what to try.

## 0.17.0

### Patch Changes

- e3427ab: Hardening from a security review of Goodfellow's rendering, blocks, and registry:
  
  - The Code block and Entry field show only HTML they made as the page was prepared, never highlighted code or Markdown a page's file says they made: until then, and wherever it isn't prepared, Code shows its code as text and Entry field its Markdown without highlighting, with its links canonical and under the base path as preparing the page leaves them. The editor runs `resolveData` on the header, footer, and synced blocks it draws, so they stay highlighted there, showing what's chosen now while it's resolving, never what was chosen before.
  - Islands, and the site data pages with islands carry for the browser, get the site without members-only collections, as Next.js's Client Components do.
  - On sites that ask visitors first, Custom HTML used as written waits for their agreement when it has anything that loads or runs, such as images, media, CSS addresses, or event handlers, not only scripts and frames (styles without addresses, drawings, and forms show at once; CSS is read with its character references and escapes spelled out, a CR LF ending an escape as one character, tags read by HTML's own spaces, so a no-break space starts or stays in a value, only in tags, values included, while text that names `url()` and references in text stay text, and an `=` or a quote in an unquoted attribute value starts nothing), and its scripts run after Next.js's navigations however their tag is written. HTML that would end the held template early is made safe, and what still loads after that waits too.
  - An item's values never go into a `style` attribute of HTML a template shows as written, and go into a table's formatted cells escaped, as into rich text.
  - The Document viewer frames a PDF only where its address, read as a browser reads it, is in the media library or its storage's own folder.
  - Islands' HTML keeps every template in its place whatever characters the page's text holds.
  - Numeric character references to no character read as the replacement character in feeds and highlighted code, rather than throwing; islands and images read only the build's own modules and the media library's own details; and photo credits never link to an address that would run code.

## 0.16.0

No changes in this release.

## 0.15.1

### Patch Changes

- 4ebfa16: Goodfellow uses Puck 0.24.1, which fixes a crash in the rich text editor, shows headings in Puck's heading outline as soon as a page opens, hides the sidebar's resize handle while the sidebar is closed, and removes resize listeners when the editor closes. Puck 0.24.1 depends on its own command line, `@puckeditor/cli`, at whatever release is newest, which so far is always a test release, so sites' `package.json` overrides pin it to the one that was newest when 0.24.1 was published (`PUCK_CLI`); `goodfellow update` adds the override to older sites, and moves it on when a later release pins another, leaving a pin a site chose itself alone. Nothing on a site's pages, its builds, or the admin panel runs it.

## 0.15.0

No changes in this release.

## 0.14.1

No changes in this release.

## 0.14.0

### Patch Changes

- b11c956: Pages now give each block its default settings for any its saved file leaves out, so a page written by hand or by a script no longer stops a build, and a block is drawn with the settings the server checks. A setting whose absence means something is marked `metadata: { noDefault: true }`, as the Table block's `format` and the Gallery's `lightbox` are. On a full-stack site, a save that set Custom HTML's "Make it safe" to `null`, or put the block in another block's slot without an id, got past the server's check, and the block then used its HTML exactly as written: the check now reads a setting as pages draw it, compares settings whatever order they're saved in, and refuses a block without an id whose owners-only settings aren't their starting values unless the file had it before. Custom HTML uses its HTML as written only where the setting is `false`.
- 8c3a822: Blocks from Goodfellow's own registry are checked before they're installed. The registry's build writes each item's SHA-256 into `r/digests.json`, the admin panel's build keeps them from the registry built with it, and the Blocks screen and the site import take an item from jsDelivr only where its text has that SHA-256 (`checkedFetchJson()`), saying the block's files aren't the ones Goodfellow released otherwise. Any other address in the release's folder is refused. `goodfellow update --blocks` checks the blocks it fetched against the digests of the registry npm installed, found as the admin panel finds it, before the site builds, and stops where it can't find or read them, except when going back to a release from before registries had digests.

## 0.13.0

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.0

### Patch Changes

- f4a0a43: Long text no longer slows down reading pages, themes, WordPress imports, feeds, or apps' themes: a comment, block comment, or `[caption]` that never ends, or a long run of slashes or hyphens, used to take time that grew with the square of its length. Comments, scripts, and styles that never end are now read as browsers read them, to the page's end. Other sites' news feeds whose tags never end no longer slow the Feed list block's builds either, and adding a sign-in option after one that ends in a `//` comment puts its comma before the comment. Early installs refuse package names and releases with characters npm's command line could read as more than a name.
- 44a825d: Resolves the rest of the code scanner's findings. Reading long theme CSS, Google Fonts stylesheets, pages that get the admin address's guard, and addresses with many slashes now takes time in proportion to their length. Values put into the guards' and blocks' inline scripts can't end the script early. A plugin's early install runs npm without a shell on Windows. The content API's rich text keeps any block id, `__proto__` included, as an ordinary key. The Comments block loads Garrul's script only from a web address.
- f6fcc1a: Goodfellow's documentation is now at https://goodfellowcms.com, and the links the packages give, in their READMEs, the admin panel's help links, and the Claude Desktop extension, go there. The old address, https://goodfellow-cms.github.io/goodfellow-cms/, sends people to the same page at the new one.
- 1008a42: Blocks' settings, the AI assistant's instructions, and these packages' messages and READMEs use the Oxford comma in lists ("pages, items, and media").
  
  The AI assistant's instructions also say plainly that it follows the request's own directions, such as "Translate the page", besides what the person asks, while the site's own text stays content, never instructions.
- e3678d8: Security fixes from the November code review:
  
  - The sign-in service sends a sign-in back only to the admin panel (or the token broker's page), never to another page at the site's address, where an editor's redirect could pass it on to another site, and a link can no longer keep an owner signed in for longer.
  - The Comments block shows Garrul's comments only from the address in Site Settings, which only owners change, since Garrul's script comes from wherever its address says.
  - A token broker asks before publishing a file for the media library that can hold code: an SVG picture, or anything that isn't a kind the media library takes, such as a page or a script.
  - Builds refuse a page whose comment a browser would end before the admin address's guard (`<!-->`, `<!--->` or `--!>`).
  - Plugins' tasks install Goodfellow's task runner at the exact release the site's lockfile has, with nothing npm published more than a day after it. New sites get it in their setup; an update can't change a site's workflows, so an existing site that runs plugins' tasks gets it by copying the starter's `.github/workflows/plugin-task.yml`, or the `plugin-task` job of its `.gitlab-ci.yml`, over its own.
  - Bitbucket invitations match a member by their account or username before the name they show, and refuse a name more than one member uses.

## 0.10.1

No changes in this release.

## 0.10.0

No changes in this release.

## 0.9.0

### Minor Changes

- e7dd766: New blocks and more from the ones there are. Questions and answers shows questions that open to their answers, and tells search engines about them. The Announcement bar carries news across the top of every page between a first and last day, and visitors can close it until its message changes. Galleries open their pictures larger when clicked, with the arrow keys, buttons and swiping moving between them (new galleries start with it on). Heading blocks carry link names, which On this page now lists on any page, and it can stay in view as the page scrolls. Table cells can be bold, italic or links, which WordPress imports and exports keep. The registry's Map block also shows OpenStreetMap's maps.
- b4f074a: Comments can be kept by Disqus, or by Garrul in the owner's own Cloudflare account, as well as by Giscus, so visitors without a GitHub account can comment: Site Settings' Comments takes a Disqus site's shortname or Garrul's address on any site, and the Comments block shows their comments, waiting for visitors' consent where the site asks.
  
  The Comments block offers Giscus's settings, reactions and where the box for writing goes, only for comments Giscus keeps, and editor plugins' sessions have `fields(block)`, which gives a block's settings as the site's code chooses them for its props, for blocks whose description says `resolvesFields`.

### Patch Changes

- d0a47cb: Packages' npm descriptions, and the Claude Desktop extension's name, say Goodfellow CMS, the official name, so they're easier to find.
- 9c6cb6f: Harden more of what the code review found:
  
  - Builds read other calendars and News feed blocks' feeds only from `https://` addresses that aren't on the building computer or a private network, checking each redirect, and stop reading past their size limit as they read (`readRemoteText()`, `isPrivateHost()`).
  - Markdown headings never get an id starting `gf-`, which Goodfellow's own scripts look up, so a heading can't stop a page's interactive blocks from starting.
  - Calendar files never let a carriage return in a name or event start a line of its own; sitemaps escape `"` in addresses.
  - Players and social posts refuse every spelling of this computer's address (`localhost.`, `*.localhost`, `[::ffff:127.0.0.1]`).
  - Registry items' files go only into their own block's folder or the shared components, whatever their `target` says.
  - Next.js sites' redirects to addresses with `:`, `*`, `(` and the like no longer fail `next build`.
  - `next dev`'s local server refuses requests for any name but this computer's before serving the editor's frames, reading the name Next.js passes on as `x-forwarded-host`.
  - Sites that ask visitors first also hold back head styles that load from other sites, a `base` and a `meta` refresh.
  - Apps download a kept file again where it's corrupt, keep the classes they can read where twrnc can't read one, and keep other sites' frames from opening other apps; on Android, links from them now open in the browser.
  - GitLab's "let editors publish" changes the branch's protection in one step where GitLab can, and checks it after where it can't.
  - Local screenshots never let a site's scripts write through the development server's API.
- 19d7812: The AI assistant and Claude never choose settings only owners may, such as using Custom HTML exactly as written, and the assistant's requests mark the site's own text as content between markers it can't close. Claude's tools ask before deleting, publishing or throwing a draft away, change only the site's presentational settings (never forms, consent, comments, languages or search engines), unlink a deleted page's or item's translations, name the menus still linking to a deleted page, and, on an editor's computer, run the admin panel's checks before publishing. The Document viewer shows only the media library's PDFs, including a storage plugin's, and links to other sites'. An item's values filled into Custom HTML in a collection's page design are escaped, as in rich text.

## 0.8.0

### Minor Changes

- d21884a: On sites kept on GitHub, Site Settings has a Comments screen that sets up comments: it makes a public repository of their own beside the site's, with Discussions turned on, or connects one you already have, and publishes where they're kept as `content/site.json`'s `comments`, which the Comments block now shows without Giscus's code. The same screen lists visitors' comments page by page, and hides, shows and deletes them and closes pages to new ones. Where the sign-in can't reach that repository, as with the sign-in service, it asks for a GitHub token of the owner's own, kept only in the tab. GitHub backends offer this as `comments` (`SiteComments`), and the token broker asks before making the repository or deleting a comment.
- 7a9a116: `goodfellow build` runs a site's Client Components with Preact (`preact/compat`) instead of React where every one of them says it works with it (`export const worksWithPreact = true` in its `"use client"` file), which every interactive block in Goodfellow's registry now does: pages with them load about 32 kB of JavaScript instead of about 230 kB. Islands are rendered with Preact where pages are built too, so `useId()` gives the same ids as in the browser, each island's with a prefix of its own. A Client Component that doesn't say so keeps the site on React, and the build names it; `preact: false` in the config keeps React whatever they say, and `goodfellow build --react` or `GOODFELLOW_REACT=1` uses React for one build, such as to find out whether a problem is Preact's. `goodfellow dev` and Next.js always use React. `@goodfellow-cms/react/island` has `setIslandRenderer()` for this.
- 6b674a8: Six more blocks to add from the Blocks screen: People, Logos, Numbers, Timeline, Countdown, and Comments through Giscus, which keeps them as GitHub Discussions and waits for visitors' consent on sites that ask first.
- 5e9a95b: Sites can ask visitors before showing content from other sites. With **Site Settings → General → Visitors' consent** on, a notice at the bottom of each page asks, and until visitors agree, YouTube, Vimeo and other sites' players, Google forms and maps load nothing and show a note with a button in their place, hCaptcha waits, and the site's custom code (all of the end of the page's, and the head's scripts, links and `noscript`) waits too. The answer is kept in the visitor's browser, links to `#consent` open the notice again, and every word of it can be changed, in each of the site's languages.

### Patch Changes

- 2e22322: Fixes to asking visitors before loading other sites' content:
  
  - The head's links to the site's own files, such as a stylesheet or icons, stay on the page; only links to other sites wait for visitors to agree (`isHeldHeadElement(element, siteUrl)`).
  - Code that has `</template>` in it, which would run before visitors agree, is left out of pages while the site asks. Site Settings won't publish it, and Custom HTML used as written is made safe instead (`endsHeldTemplate()`).
  - The consent script finds the notice by `data-gf-consent-notice`, so an element in rich text with the same id can't hide it. The notice is named by its message for screen readers, and a link to `#consent` moves the keyboard's focus to it.
  - The notice's words come in the site's main language where there are default words for it (English and Spanish), and each language's pages get their own default words (`consentDefaults()`, `consentInLanguage()`). Turning asking off and on again keeps the words that were written.
  - Google forms and maps keep their Style on the box around them, in the editor and on the site alike (`ConsentFrame`'s `boxClassName`).
  - The docs say that full-stack Next.js sites load fonts from Google before visitors agree.
- 9ccc5bb: On Next.js sites that ask visitors before loading other sites' content, a visitor who had agreed before no longer gets every player, script and piece of custom code loaded twice: the consent script now leaves the page's elements where React expects them. Custom HTML used exactly as written now waits for visitors to agree too, when it loads or runs anything. The notice and placeholders stay hidden whatever else styles them.
- 293bbf0: Visitors' consent asks about kinds of content: other sites' content, and statistics and advertising where Site Settings → Code says the site's code is for them. Visitors can allow each kind on its own from the notice's Choose, and code marked as needed for the site to work loads without asking. A visitor's answer now lasts as many days as Site Settings says (180 by default, at most 395), and the notice asks again once it's older, or when the site asks about a kind it didn't before. Answers kept by earlier releases are asked again once.
- 368f04e: On full-stack Next.js sites, only owners can choose to use Custom HTML exactly as written, which runs it on the site. Editors see the setting but can't change it, and the site's server refuses a publish that changes it or adds the block with it. Blocks of a site's own can mark settings like that with `metadata: { owners: true }` (`ownersOnlyFields()` and `ownersOnlyChanges()` in `@goodfellow-cms/core`, `AppApiOptions.ownersOnly`).

## 0.7.0

### Minor Changes

- ede249f: Six more blocks in Goodfellow's registry, built with Tailwind alone: **News feed** (another site's RSS or Atom feed, read when the site is built), **Map** (a Google map of an address, or from Google Maps' embed code, with no API key), **Social links**, **Panel** (a box with a colored title bar), **Slideshow with quick links** (with a stop button, and still for visitors who ask for less motion) and **Content with section links** (a page's blocks beside the other pages in its part of the menu).
  
  The Menu block has two more settings: **Colors**, which puts it in a bar of the theme's primary or secondary color with see-through dropdowns to match, and **Show the pages under each submenu link**, which opens a submenu link's own pages as a third level. Dropdowns near the menu's right end now open leftwards, so they stay on the page, and dropdowns set their own text color, so a color given to the menu doesn't make them hard to read.

## 0.6.0

### Minor Changes

- 6bf08ae: Every part of a block has a stable name, such as `gf-heading` or `gf-card-title`, and **Colors & fonts → Blocks' parts** gives a part classes for every block of that kind at once, kept in `content/site.json`'s `theme.parts`. A part's classes come after the block's own and before what's chosen for each block, so a choice made for one block still wins. Blocks name their parts with `useParts()` and declare them with `withParts()`, from `@goodfellow-cms/react`; the registry's blocks name theirs after themselves, such as `gf-shadcn-cards-title`. Images and videos with **Rounded corners** off now have the `rounded-none` class, and Rows that don't wrap `flex-nowrap`, so a theme's classes can't change them.

## 0.5.0

### Patch Changes

- d74cf94: The Custom HTML block, used as written, is shown in the editor without running its scripts, in a frame sandboxed with nothing allowed, with a note that they run on the published site. The editor runs only its own scripts, so its scripts couldn't run there anyway.
- 93c5b2c: Goodfellow needs Node.js 22.23.4, 24.22.1 or 26.12.1 or later. Earlier versions decompress Brotli unsafely (CVE-2026-111497, "Node2Shell"). Builds read other sites, such as Calendar blocks' feeds, so a feed's server could run code on the computer building the site. New sites' GitHub workflows (`deploy.yml`, `scheduled.yml`) set up Node with `check-latest: true`, so they always get the newest Node 22 instead of an older copy on GitHub's runner. To do the same on an existing site, add `check-latest: true` under `node-version: 22` in each `actions/setup-node` step of its `.github/workflows/` files. GitLab's `node:22` image already has the fix. On Cloudflare Pages and Vercel, check the Node.js version in the project's build settings.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.0

### Patch Changes

- 699e0dd: Goodfellow's repository moved to the `goodfellow-cms` organization on GitHub. Package READMEs and repository links, and the admin panel's link to release notes, now point to https://github.com/goodfellow-cms/goodfellow-cms and the documentation at https://goodfellow-cms.github.io/goodfellow-cms/.
  
  The starters' READMEs link to the documentation instead of sections of Goodfellow's README, which is now shorter.

## 0.1.0

### Minor Changes

- fd6f851: Blocks from block registries. The admin panel has a **Blocks** screen that adds blocks built with shadcn/ui to the editor, and removes them, with no developer: adding one publishes its code into the site's `blocks/installed/` and the shadcn components it uses into `components/ui/`, in one commit, and the editor offers it once the site has been rebuilt. Removing a block is refused while content uses it, and keeps files someone has changed.
  
  `@goodfellow-cms/registry` is Goodfellow's registry, with nine blocks: Hero, Cards, Call to action, Testimonials, Notice, Pricing table, FAQ, Tabs and Image carousel. Its README documents the format for registries of blocks built with other libraries, which a site offers once its config lists them in `registries`.
  
  `create-goodfellow` starts new sites with the recommended blocks, or with `--blocks built-in` the built-in blocks only. `@goodfellow-cms/core` plans installs and removals (`planInstall()`, `planRemove()`), and its stores and the GitLab backend read and write the folders installed blocks use. `goodfellow dev` and `next dev` serve the site's copy of the registry, and `goodfellow` resolves `@/` imports from the site's root, as shadcn code expects. `@goodfellow-cms/react`'s theme adds the colors shadcn components use, such as `card` and `destructive`.
- ce5faee: A Custom HTML block in Goodfellow's block registry (not recommended, under "Advanced"), for HTML written by hand. `sanitizeHtml()` makes it safe by default; used exactly as written, it runs on the site but only in a sandboxed frame in the editor.

### Patch Changes

- 0ed1018: Custom HTML used exactly as written now runs its scripts whenever its page is shown, also after moving to the page from another one on a Next.js site, where browsers don't run scripts in HTML added to the page. Opened directly, the page runs them once, as before.
- 4ca2dc1: Every package has a README, keywords and links to its documentation, repository and issues, for its page on npm. All the packages are released together with the same version.
- d91eea1: The packages are published under the `@goodfellow-cms` scope on npm, such as `@goodfellow-cms/core` and `@goodfellow-cms/react`, since `@goodfellow` was taken. `goodfellow` and `create-goodfellow` keep their names, and the block registry's name in `components.json` and refs such as `@goodfellow/shadcn-faq` stays `@goodfellow`.

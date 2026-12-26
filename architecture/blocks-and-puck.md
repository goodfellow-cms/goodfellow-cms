# Puck and Blocks

Detailed reference for Puck integration and built-in blocks. Read
[packages/blocks/AGENTS.md](../packages/blocks/AGENTS.md) first for package invariants.

## Puck

- Use `@puckeditor/core`. `@measured/puck` is the old package name; don't import it.
- Puck is pre-1.0 and its minor versions have breaking changes. Pin an exact version in every package, and upgrade it in
  one dedicated change across the workspace, checking what its new release depends on (see Tooling's Overrides).
- Prefer Puck's own APIs (slots, the `metadata` API, `richtext` fields, plugins, overrides, the dictionary,
  `FieldGroup`) over reimplementing them.
- **Field types:** everything that reads blocks' fields without rendering them knows each of Puck's types: the
  edited-data checks (`checkEditedData()`), the AI assistant's schemas and answer checks (`fieldSchema()`,
  `cleanValue()` in `@goodfellow-cms/ai`), and the frame's labels (`withLabels()`). A `checkbox` field holds the chosen
  options' values as a list, in the field's order. A type Puck adds needs handling in each, or its values are taken as
  they come and left out of the assistant's schemas.
- **Rich text** is rendered by Goodfellow, never by Puck's renderer, which loads TipTap and happy-dom and renders after
  a Suspense boundary: every `Render` (both renderers', and the editor frames' header, footer, item preview and synced
  blocks) gets `richTextTransforms` from `@goodfellow-cms/react` (`rich-text.tsx`, Puck's `fieldTransforms`, which reach
  rich text in arrays and objects too), which renders `<div class="rich-text">` holding `cleanRichText()`'s HTML (core's
  `content/sanitize.ts`): `RICH_TEXT_TAGS`, the formatting Puck's editor makes (its TipTap schema), with text alignment
  as it writes it, a code block's `language-…` class, links only to `isSafeUrl()` addresses and opened in a new tab only
  where `setLinkTargets()` said so, and plain text as a paragraph; anything else keeps its text, and scripts, styles and
  frames go whole, so rich text can't load another site's image. The editor's own canvas still edits rich text with
  Puck's editor. A field's own TipTap extensions (`tiptap.extensions`) show only what `RICH_TEXT_TAGS` keeps, so a block
  that needs more renders its HTML itself.
- **The editor's frame** turns on Puck's drag handle in each block's action bar (`dnd: { enableDragHandle: true }`),
  whose text is the dictionary's `action-drag`.

## Blocks

- **Never rename** a block's key in a site's `blocks` or any of its props. Content files refer to blocks and props by
  name, so a rename needs a content migration.
- **Default settings:** `preparePage()` and `prepareLayout()` put each block's `defaultProps` under its saved props
  (`withDefaultProps()` in `prepare.ts`, in slots too, in objects and lists as well, with a default's own slots empty,
  and leaving a block the site doesn't have as it is, for Puck to leave out, where Puck's `walkTree()` would throw),
  since Puck fills them in only when the editor adds a block, and a page written by hand, by a script or before a
  setting existed can leave some out; blocks can count on every setting. A setting whose absence says something is
  marked `metadata: { noDefault: true }`, such as the Table block's `format` and the Gallery's `lightbox`.
- **CSS classes:** every block has a `className` prop. Declare `className: classNameField` and apply it to the block's
  outermost element. A block that doesn't declare it gets wrapped in a `<div>` that carries the classes.
- **Style:** `classNameField` is the block's Style setting: a text field marked `metadata: { style: true }`
  (`isStyleField()`), so the AI assistant (its `STYLE_HINT`), the Claude connector, the content checks, and editor
  plugins see the classes it holds, which the editor's frame draws as controls (`withStyleFields()` in
  `frame/style-field.tsx`, on blocks' fields, the root's, and what `resolveFields` gives, and never in the config it
  describes to the page). Alignment, text size, colors (the theme's as `text-primary`, or the editor's own as
  `bg-[#hex]`), space inside and around, rounded corners, and the sizes of screen a block is hidden on (`hiddenOn`,
  `SCREEN_SIZES`: phones below `sm`, tablets to `lg`, computers from it, as `max-sm:hidden`, `sm:max-lg:hidden` and
  `lg:hidden`, the fewest of them, never plain `hidden`, which blocks use with `dark:block`; not offered for the page)
  are read and written by `readBlockStyle()` and `withBlockStyle()` (core's `block-style.ts`, which keeps classes it
  doesn't cover, first and in order, and writes only values a class can say); a block with its own `align` field gets no
  text alignment there. The site's Tailwind finds the classes through `@source "../content"`, as any class in content.
- **Combining classes:** use `cx()` from `@goodfellow-cms/react`, with `className` last. It uses tailwind-merge, so an
  editor's classes override the block's defaults instead of conflicting with them.
- **Named parts:** give every part of a block a stable name with `useParts()` from `@goodfellow-cms/react`
  (`part("gf-card-title", own, ...chosen)`): the name, then the block's own classes (with the looks it offers, such as a
  style, a size, or a heading level), then the theme's (`theme.parts` in `content/site.json`), then what an editor chose
  for the block (alignment, spacing, toggles such as rounded corners, and states such as the current page), with
  `className` last. Declare a block's parts, with what owners call them, with `withParts()`, which `describeSite()`
  carries to the admin panel's page (the Theme tab's `PartsEditor`, `parts-editor.tsx`) and `goodfellow-site.json`.
  Built-in blocks' names are in `parts.ts` in `@goodfellow-cms/blocks`, and `parts.test.ts` keeps every published one;
  registry blocks start theirs with `gf-` and the item's name. Client Components get their parts' classes from the block
  as plain props, unless they read `useSite()` already. Scripts that add elements get theirs from attributes the block
  renders, as the Search box's results do. Never rename or remove a part's name: themes refer to them, as content does
  to props.
- **Complete class names:** write Tailwind classes as complete strings, using lookup tables for options
  (`{ sm: "gap-3", md: "gap-6" }`). Never build class names from parts, or Tailwind won't find them.
- **Theme tokens:** style with theme classes (`bg-primary`, `text-muted-foreground`, `font-heading`, `rounded-lg`)
  rather than fixed colors, so blocks follow the site's theme. Form fields' edges use `border-field`, not
  `border-input`, which shadcn/ui's dark outline buttons and tabs fill with: the theme's border as it shows over the
  background (`overBackground()`), which `themeToCss()` makes only as much darker or lighter as WCAG's 3:1 needs
  (`--gf-field`, `CONTROL_CONTRAST`), or a mix of the text and background where it can't read the colors, dark mode's
  included.
- **Dark mode** is off until a site turns it on (`theme.darkMode` in `content/site.json`, with `theme.darkColors` and
  `logo.darkSrc`). Then `themeToCss()` adds dark colors (`darkThemeColor()`, falling back to
  `DEFAULT_DARK_THEME_COLORS`) for `prefers-color-scheme: dark`, and pages get
  `<meta name="color-scheme" content="light dark">` (`colorSchemeMeta()`, in both renderers). Theme tokens follow by
  themselves. `dark:` classes go through `@custom-variant dark` in `@goodfellow-cms/react/theme.css`, which applies them
  only on pages with that meta, so light-only sites never use them, and wherever `COLOR_SCHEME_ATTRIBUTE`
  (`data-gf-color-scheme`) says `dark`, which is how the admin panel's previews show a site dark
  (`PreviewStyles.scheme`, like the admin panel unless the Theme tab's Preview says otherwise) and how the Dark mode
  switch block shows a visitor's choice (`darkModeScript()` in core's `block-scripts.ts`, kept in `localStorage` under
  `COLOR_SCHEME_STORAGE_KEY` and put back before the page shows by `colorSchemeScript()`, an inline script both
  renderers add to sites with dark mode; the Next.js starter's `<html>` has `suppressHydrationWarning` for it).
  `color-scheme.ts` in core has no imports, since the switch's script uses it in visitors' browsers. Where a block needs
  a different file in dark mode, render both with `dark:hidden` and `hidden dark:block`, as SiteBrand does with the dark
  logo. Code highlighted "like the page" (`colors: "page"`, and Markdown's code) carries Shiki's dark colors as
  variables on sites with dark mode, which `@goodfellow-cms/blocks/styles.css` uses in dark mode.
- **Site data:** read menus, settings, collections, and the site's pages (`useSite().pages`, `pageLinks()` and
  `pageTree()` in core's `content/page-links.ts`, in the page's language, which every place that makes a site's context
  fills in) with `useSite()`. Never copy them into a block's props.
- **Fields the editor draws:** a field blocks can't draw themselves, since only the admin panel's code runs in the
  editor, is a custom field marked in its `metadata`, such as `tableField()`'s, whose render the editor's frame replaces
  (`withTableFields()` in `frame/table-field.tsx`, a grid of cells), and that draws nothing anywhere else.
- **Links and images:** render them with `SiteLink` and `SiteImage` from `@goodfellow-cms/react`, never `<a>` and
  `<img>`, so they follow the site's base path and use the renderer's components (`next/link`, `next/image`). `SiteLink`
  leaves out an address `isScriptUrl()` finds, keeping the link's words, whatever the checks let through. Any other
  root-relative address, such as a CSS background, goes through `withBase(url, useSite().base)`.
- **How images load:** blocks pass `SiteImage` `loading="lazy"` and the `sizes` their layout shows the image at, as a
  table beside the one of its column classes. `SiteImage` puts `auto` before a lazy image's `sizes`, so browsers that
  can measure it do, with the photo's own size in `contain-intrinsic-size`, which keeps the layout as it was. The page's
  first picture loads at once with `fetchpriority="high"` instead: `leadImage()` in `prepare.ts` finds it in the blocks'
  image fields, in order, or through `withLeadImage()` (CollectionList's cards, EntryField, MediaText, Section's
  background), unless a screenful of words comes first, and `SiteImage` knows it from `useSite().leadImage`. Pictures
  out of sight at first, such as a slideshow's later ones, pass `fetchPriority="low"`, which wins.
- **Section's background** is a decorative `SiteImage` behind its content, so it gets smaller copies and a place in the
  loading order. It's a CSS background only where the Section's own classes or the theme's place one
  (`PLACES_BACKGROUND`, such as `bg-fixed`), which an image can't follow. It's cut to fill the Section, so its `sizes`
  is a `max()` of the window's width and what the Section's least height makes of its shape, which `SiteImage` doesn't
  put `auto` before.
- **Uploaded videos** keep their space with `videoSpace()`: the size `readMediaSizes()` reads from the file (core's
  `video-size.ts`), or 16 to 9 until the browser knows (Media and text passes its shape in `--gf-video-shape`).
  `autoplayScript()` holds one that plays on its own (`AUTOPLAY_ATTRIBUTE`) for visitors who ask for less motion.
- **Headings:** blocks that are a page's headings say so with `withHeading()` in `@goodfellow-cms/react` (the Heading
  block's text, level, and optional `anchor`), and `pageHeadings()` gives each a link name unique on the page
  (`headingAnchors()` in core's `content/page-headings.ts`, beside an item's Markdown headings' ids), which
  `preparePage()` puts in `useSite().headings` and the content API's page files, and the editor's frame works out again
  as the page changes. Heading blocks render it as their `id`, and On this page (`listedHeadings()` in `docs-data.ts`)
  lists them, or an item's Markdown headings where it has a Markdown body.
- **Formatted table cells:** the Table block's cells are HTML limited to `TABLE_CELL_TAGS` (bold, italics, underline,
  strikethrough, code, links, and line breaks), rendered through `tableCellHtml()`, where its `format` is `html`, as
  every new table's is. Tables from before have none, and their cells are plain text: `render` escapes them
  (`escapeCellText()`), and `resolveData` makes them formatted once they change or where pages are built, never on the
  editor's `load`, which would count as an unpublished change. `format` is a custom field that draws nothing, so the AI
  assistant and the connector keep it, marked `noDefault`, so pages don't give tables from before the default. The
  editor's grid edits each cell as formatted text (`RichCell` in `frame/table-field.tsx`); the content API gives the
  cells as rich text by `cells.<row>.<column>`, which apps draw; WordPress imports and exports keep their links and
  formatting.
- **Breadcrumbs:** the Breadcrumbs block's way to the page comes from `breadcrumbs()` in core's `content/page-links.ts`
  (the home page of the page's language, then each of `pages` whose address is above it, then the page, an item by its
  title, a page a block adds after the page it's on), through `pageBreadcrumbs()` in `links.ts`, which its native
  version shares. It's marked up as schema.org's `BreadcrumbList` with microdata (`itemScope`, `itemProp`, and
  `<meta itemProp="position">`, which React renders in place), not JSON-LD, so it needs nothing from `structuredData()`.
  It shows nothing on the home page or without a `path`, as in a Next.js layout.
- **Menus on phones:** Menu's `menuButton` (`MenuButton` in `links.ts`: `never`, `sm`, `md`, `lg`, `always`, from
  `MENU_BUTTON`'s complete classes) shows every level of its links in a `<details>` panel, with no JavaScript, below the
  breakpoint chosen. Its native version has the button below the same breakpoint, and on phones for any menu with
  submenus (`hasSubmenus()`).
- **Submenus** of a menu across the page open while the pointer is over their link, where it can hover, or with the
  arrow beside it (`SubmenuButton`, named by `submenuLabel` and its link). `menuScript()` sets its `aria-expanded`,
  closes others, and answers Escape; the blocks' `styles.css` shows the list right after it (`data-gf-submenu`) by that,
  so keep the two side by side. `<html data-gf-menus>` says the script ran; without it, submenus open on focus.
- **Less motion:** what moves, turns, or resizes in a block has `motion-reduce:` classes of its own (tested). Nothing
  turns off every transition, so colors and fades stay.
- **Built-in blocks never need React in visitors' browsers,** those there are and any added later: they render plain
  HTML, and what they do in the browser beyond HTML and CSS (`<details>`, `:hover`, `:focus-within`) is a small script
  of its own in core's `block-scripts.ts` (`copyScript()`, `darkModeScript()`, `searchScript()`, `menuScript()`,
  `lightboxScript()`, `autoplayScript()`, `announcementScript()`, `oneOfScript()`), with no imports but constants,
  listening on the whole document rather than on its elements and doing nothing a second time, so it works on what
  Next.js's navigations add, and never moving or removing the page's elements, which Next.js's React may take over
  before or after it runs (`suppressHydrationWarning` on what it changes). Each is marked by an attribute
  (`BLOCK_SCRIPTS`), and `goodfellow build` adds a script only to pages with its attribute (`blockScriptsFor()`), while
  Next.js's layout, which can't know the page, has them all (`BlockScripts`). Where a script needs an address, a
  `data-gf-base` attribute carries the site's, which `applyBasePath()` gives the base path. The only Client Component
  left, the Language switch in a Next.js layout (`language-switch-client.tsx`), runs only where Next.js has React
  anyway. A new built-in block adds its script there, with a test in `block-scripts.test.ts`. The one script a block
  renders itself is `announcementHideScript()`, which a closable Announcement bar puts just before itself where pages
  are built, so a bar the visitor closed (remembered by `announcementHash()` of its message and link, in
  `ANNOUNCEMENT_STORAGE_KEY`) is hidden before it shows; it reads only hashes back from storage.
- **Interactive parts** of sites', registries', and plugins' blocks can go in a Client Component, a file starting with
  `"use client"`, which may use any hooks; pass it plain values and content (`children`) only. They run in the browser
  with Next.js and `goodfellow build` alike (see Islands). A page with one loads React, so avoid them where HTML and CSS
  will work.
- **No hooks in `render` itself**, other than `useSite()` and `useParts()`, which reads it: blocks render as Server
  Components in Next.js, where hooks such as `useState` fail.
- **Labels:** field labels and option names are for non-technical users ("Space above and below", not "padding-y").
- **Finding blocks:** the editor's block list has a search box (`BlockSearch` in the admin panel's
  `frame/block-search.tsx`, Puck's `drawer` override, listing what it finds with Puck's `Drawer`), which finds blocks by
  their labels, names' words, groups, and keywords (`withKeywords()` in `@goodfellow-cms/react`, carried in
  `describeSite()` as `keywords`; the built-in blocks' are `BLOCK_KEYWORDS` in `@goodfellow-cms/blocks`, which a test
  keeps complete, with WordPress's names for its blocks among them). The built-in groups start open where they fit
  what's edited (`OPEN_CATEGORIES`, applied by `createPuckConfig()` where a site's config doesn't set
  `defaultExpanded`); sites' own and installed groups start open. Each item shows its block's icon in place of Puck's
  drag handle (`drawerItemWithIcon()` in `frame/block-icon.tsx`, Puck's `drawerItem` override, which the search's
  results use too): `withIcon()` in `@goodfellow-cms/react` gives a block Lucide-style shapes on a 24-unit grid, kept
  only as plain shapes and numbers (`cleanBlockIcon()` in core's `block-icons.ts`, also applied when reading
  `goodfellow-site.json`), carried in `describeSite()` as `icon`, so editor plugins draw them too; the built-in blocks'
  are `BLOCK_ICONS` in `@goodfellow-cms/blocks` (`src/icons.ts`, written from lucide-react's icon data with its license
  by `pnpm --filter @goodfellow-cms/blocks update-icons`, never by hand), which a test keeps complete, and blocks
  without one get a box.
- **Versions for apps:** every built-in block has a native version beside it (`<file>.native.tsx`, in `nativeBlocks`),
  which a test keeps complete: a new built-in block needs one, and what both show goes in a module with no React (see
  Apps).
- **Accessible output:** blocks' own headings never skip a level (a list's items' titles go one level under its heading,
  or are level 2 without one), images only there to look nice get `alt=""` and `aria-hidden`, and nothing landmark-like
  (`<aside>`) goes inside `<main>`. Builds check the starters', the example's, and the docs' pages, and a test expects
  no problems.

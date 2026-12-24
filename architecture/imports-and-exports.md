# Imports and Exports

Detailed reference for WordPress import/export, Markdown folder import/export, and moving content between Goodfellow
sites. See [AGENTS.md](../AGENTS.md) for repo-wide rules.

## Moving from WordPress

- **Split:** `@goodfellow-cms/core/wordpress` (`src/wordpress.ts`, an entry of its own so its HTML parser, htmlparser2,
  is loaded only where sites are imported or exported) reads a WordPress site into one model (`WordPressSite` in
  `wordpress/model.ts`): from an export file with `readWordPressExport()` (`export-file.ts`), or from its address with
  `fetchWordPressSite()` (`rest.ts`), through WordPress's REST API, which allows browsers' requests but shows menus only
  to people signed in, and content only as it's shown, giving up on an answer longer than `MAX_ANSWER_BYTES` or slower
  than `ANSWER_TIMEOUT`, on any page of a list (only WordPress's 400 for a page past the last ends one).
  `planWordPressImport(site, content, options)` (`import.ts`) works out the file changes and the media to copy with no
  disk or network access, so the admin panel and the command line import the same way.
  `htmlBlocks()` (`paste.ts`) is the same conversion for HTML pasted into an editor plugin: `itemParts()` (block markup
  by its blocks, other HTML as shown, with no shortcodes expanded) and `partBlocks()` without Sections, with
  `BlockWriter`'s `prefix` giving each paste ids of its own. Core has no DOM, so HTML and XML are read with
  htmlparser2's documents (`html.ts`), never `DOMParser`.
- **Blocks:** `parseBlocks()` (`blocks.ts`) reads saved block comments with a parser of its own, since WordPress's is
  GPL-licensed, in one pass however its comments are arranged. `itemParts()` (`convert.ts`) turns content into `Part`s:
  block by block where it has block comments, element by element otherwise (classic content after `autoParagraphs()` and
  `expandShortcodes()`, and the API's shown HTML, by WordPress's class names), noting what it simplifies
  (`ConversionNote`); synced patterns that place each other are put in place at most `MAX_SYNCED_PLACED` times in an
  item, the rest left out with a note. Pages' parts become built-in blocks (`pageBlocks()` in `page-blocks.ts`,
  `IMPORT_BLOCKS`, with rich text written by `richTextHtml()` with only what the Text block's rich text keeps), and
  WordPress's blocks that have built-in blocks of their own (`WORDPRESS_BLOCKS`: Separator, Pullquote, Preformatted,
  Verse, Details, Table, File, Audio, Media and text, Gallery, Page list, social posts' embeds as `Embed`, files
  WordPress shows PDFs of as `Document`, and covers' overlay, height, and focal point on Sections) become those where
  the site has them (`PageBlocksOptions.blocks`), and otherwise what the blocks above would show, as before they
  existed; posts' become Markdown (`partsMarkdown()` in `markdown.ts`), since a collection of Markdown items keeps their
  pictures, tables, and code.
- **Addresses:** pages keep theirs (or `unreservedPagePath()`'s, where theirs is reserved); posts are a `posts`
  collection whose address pattern is their old one where a pattern can say it, and `/news/{slug}` (or the first of
  `LIST_NAMES` no other collection uses) otherwise. Every link goes through the plan's `link()`, so links to imported
  pages get their new addresses, uploads become media, and anything else stays on the old site, listed in `notes`. Old
  addresses that changed, and category and tag archives, become redirects. Copied images' alt text in WordPress's media
  library becomes their descriptions in `content/media.json` (see Media's Descriptions), which exports write back as
  `_wp_attachment_image_alt`.
- **Media:** a plan lists `media` to copy, once per file whatever size of it content used (`mediaKey()`), and only what
  content uses. Callers download it, then plan again with `copied`, so content links to files that couldn't be copied
  where they are. The admin panel (`import-screen.tsx`, Site Settings' Import / Export tab) copies only from sites that
  allow browsers' requests, through `prepareUpload()`, each file up to `MAX_COPIED_MEDIA_BYTES` and `COPY_MEDIA_TIMEOUT`
  (`copyMedia()`); `importWordPress()` in `@goodfellow-cms/core/node` (`node-wordpress.ts`, used by
  `goodfellow import wordpress`, `goodfellow-next import wordpress`, and `create-goodfellow --wordpress`) copies every
  file it may, downloading with `readRemoteBytes()` (`hosts.ts`: `readRemoteText()`'s rules, apart from the host it read
  the site from by its address, which the person chose; attachments' addresses must be `http(s)`), removes JPEGs' Exif
  details with `withoutJpegDetails()`, and leaves out SVGs, which only the admin panel can make safe, and files over
  `MAX_UPLOAD_BYTES`. `goodfellow dev` optimizes htmlparser2 at startup, or Vite would reload the admin panel the first
  time the import screen loads it.
- **Words:** what the import writes into content (the collection's and its fields' names, "All posts") comes from
  `WordPressImportNames`, which the admin panel fills from its string table; notes are data, which the admin panel and
  `formatWordPressImport()` put in words.
- **Exporting:** `wordPressExport(content, { mediaFiles })` (`export.ts`) writes the site as loaded as a WordPress
  export file (WXR 1.2), with no disk or network access, and `WordPressExportNote`s for what it leaves out. Pages keep
  their addresses as a tree of pages ("home" for the home page, never "Page not found"); collections with an address
  pattern become posts, each a category, with tags from their choice fields; schedules become `future` or `draft`;
  members-only pages and items (`isMembersOnly()`, `isMembersCollection()`) become `private`, or drafts while waiting to
  be shown, with a `members` note, since WordPress has no members and can't schedule a private post, and only its
  editors and administrators read private posts; menu links to drafts and private items are left out; menus become
  `nav_menu_item`s; and the media library becomes attachments at the Site address, which WordPress's importer downloads.
  Titles, excerpts, menu labels, and categories' names are escaped before their CDATA (`plain()`), since WordPress shows
  them as HTML; a rich-text summary's excerpt is its HTML as a page shows it (`cleanRichText()`). Blocks become
  WordPress's core blocks (`puckBlocks()`, the blocks made for WordPress's own as theirs, with `gutenberg.ts` writing
  each as the block editor saves it, so WordPress opens them as blocks: `wpBlock()` escapes attributes as WordPress
  does, and `htmlBlocks()` turns rich text and Markdown's HTML into paragraphs, lists, quotes, tables, and the rest);
  blocks with nothing like them in WordPress (`LEFT_OUT`) are dropped with a note, and blocks of the site's own export
  what's in their slots. The admin panel downloads it on the same tab (`ExportSection`), and `exportWordPress()` in
  `@goodfellow-cms/core/node` writes it for `goodfellow export wordpress` and `goodfellow-next export wordpress`, with
  `formatWordPressExport()`. A test imports an export again, so both directions agree, apart from members-only and
  hidden pages and items, which the importer leaves out as it does WordPress's drafts and private posts.
- **Tests** use `sampleWordPressExport()` and `fakeWordPress()` from `@goodfellow-cms/core/testing`, a made-up parish's
  site as an export file and as WordPress's API answers it, which `wordpress.spec.ts` routes the browser's requests to.

## Importing Markdown folders

- **Planning:** `planMarkdownImport(files, read, content, options)` (core's `markdown-import.ts`, exported from
  `@goodfellow-cms/core/wordpress`, since it shares its conversion) plans bringing a folder of Markdown files in with no
  disk or network access, as the WordPress import does: `files` is every file by its path in the folder, `read` a
  Markdown file's text. `markdownFolders()` lists the folders with Markdown in them, the top's suggested as pages and
  every other folder as a collection, which `options.folders` changes; a collection folder's own `index.md` or
  `_index.md` is its list page.
- **Pages** are the Markdown as HTML (marked, without `markdownToHtml()`'s escaping, since `itemParts()` with `rendered`
  keeps only what it knows and leaves scripts out), turned into built-in blocks with `pageBlocks()`, at `about.md` →
  `/about` (`index`, `_index`, and `readme` being their folder's), `permalink`, `url`, or `slug` winning, with
  `unreservedPagePath()` (core's `content/paths.ts`, which the WordPress import uses too) giving an address
  `isReservedPagePath()` refuses one a page can have; the top's index replaces `/` only with `replaceHome`, and
  addresses the site has are left out (`taken`) without `replacePages`. **Items** keep their Markdown
  (`rewriteMarkdown()` changes links' and pictures' addresses outside code, making links that go nowhere their words),
  with front matter the import knows (`KNOWN`) as fields, and the rest left out (`fields` note) unless `keepFields`.
- **Links and media:** every link goes to a file's new address, an old address's (`permalink`, or where the file was),
  or a page the site has, or becomes its words (`missing-links`), so publishing never stops at a broken link; pictures
  beside the files (or under `static/`, `public/`, `assets/`) are copied once each (`MarkdownMediaCopy`), and callers
  read them, then plan again with `copied`, as the WordPress import does. Changed addresses, `aliases`, and
  `redirect_from` become redirects, never from folders starting with `_`.
- **Where:** the Import / Export tab's `MarkdownImportSection` (`markdown-import.tsx`) reads a folder chosen with
  `webkitdirectory` (copying the `FileList` before clearing the box, which empties it), prepares media with
  `prepareUpload()`, and publishes into a draft where drafts come too (`drafts`); `importMarkdown()` and
  `formatMarkdownImport()` in `@goodfellow-cms/core/node` (`node-wordpress.ts`) do it on disk for
  `goodfellow import markdown` and `goodfellow-next import markdown` (`markdownFolderChoices()` reads `--pages` and
  `--collection`), leaving out SVGs and files over `MAX_UPLOAD_BYTES`.

## Exporting Markdown folders

- **Writing:** `markdownExport(content, options)` (core's `markdown-export.ts`, exported from
  `@goodfellow-cms/core/wordpress`, since it shares its conversion) writes the site as a folder of Markdown files with
  no disk or network access, from its content alone, never its code, so it works in the admin panel's page: each page
  and item at its address (`about.md`, or `about/index.md` where others are under it; collections without pages in
  `_<id>/`), with YAML front matter (`title`, `description`, `permalink`, redirects to it as `aliases` and
  `redirect_from`, `lang`, `translationKey`, `noindex`, `image`, items' `date` and fields by their names, schedules as
  `publishDate`, `expiryDate`, and `draft`), `menus.json`, and `media` to copy into `media/`. Blocks become Markdown
  through the WordPress export's `puckBlocks()` (with `expandSyncedBlocks()` first, and an Image's empty alt text taking
  the media library's description, `ConvertContext.describe`), then `itemParts()` and `partsMarkdown()`; blocks Markdown
  can't hold (`LEFT_OUT`) are left out with a `left-out-block` note, and blocks of the site's own export what's in their
  slots. Markdown items keep their body, with its HTML written as text (`markdownWithHtmlAsText()`), as the site shows
  it, and code left as it is only where every program finds the same code, which indented code never counts as, nor a
  fence with a line outside its list or quote; rich text becomes Markdown, which goes through the same function. The
  programs it's checked against are the CommonMark ones and kramdown, Jekyll's, which pairs backticks and fences by its
  own rules and reads `{: …}` as attributes. Every body then goes through `markdownWithTemplatesAsText()`, code too:
  Jekyll and Eleventy run Liquid, and Hugo its shortcodes, before they read the Markdown, and Jekyll 3 has no setting in
  front matter to turn that off. Only blank lines are taken off a body's start, never its first line's indent. Links
  keep the site's addresses through `pageLink()` (`links: "site"`, the default, which Hugo, Jekyll, Eleventy, and Astro
  serve the files at), or become paths to the exported files (`links: "files"`, for notes apps), through
  `rewriteMarkdown()`. What a schedule hides is left out unless `scheduled`. Media a storage plugin keeps is linked at
  its storage's address (`withStoredMedia()`), not copied.
- **Where:** the Import / Export tab's `MarkdownExportSection` (`markdown-export.tsx`) zips it with `siteArchive()`, in
  one folder named by `markdownExportName()`; `exportMarkdown()` and `formatMarkdownExport()` in
  `@goodfellow-cms/core/node` (`node-wordpress.ts`) write it into an empty folder (`MarkdownExportError` otherwise) for
  `goodfellow export markdown` and `goodfellow-next export markdown` (`--scheduled`, `--links site|files`). A test reads
  an export back with `planMarkdownImport()`, so both directions agree.

## Moving content between Goodfellow sites

- **The export** is **Download a copy**'s zip (see Backends' Download a copy) with `goodfellow-transfer.json`
  (`TRANSFER_MANIFEST`, `transferManifest()` in core's `site-transfer.ts`: the release, content versions, and blocks it
  uses), which `siteCopyArchive()` adds; the Import / Export tab's `SiteExportSection` (`site-transfer.tsx`) makes the
  same file. `exportSite()` and `formatSiteExport()` in `@goodfellow-cms/core/node` (`node-transfer.ts`, with fflate's
  `zipSync`) write it for `goodfellow export site` and `goodfellow-next export site`. "Copy" is the staging term (see
  Copies of a site), so code calls this a transfer.
- **Planning:** `planSiteImport(files, site, options)` works out the changes with no disk or network access:
  `transferPaths()` finds the site's files in an archive (under one folder too, and only `isTransferPath()`'s), the
  export is loaded with `loadSiteContent()` first (older files migrated, newer refused as `SiteImportError` `newer`),
  and files come across as they are. Adding (the default) brings in pages, collections, items, synced blocks, and media,
  and, where chosen, menus (merged by name), Site Settings with styles, code, and admin text, the header and footer, and
  redirects the site lacks; what both have differently is a `SiteImportConflict`, kept as the site has it unless `take`
  names it. A collection with other fields brings only the items that fit its fields (`itemsFit()`), or, taken, replaces
  the site's whole. Replacing makes the site's content the export's and removes the rest. `NEVER_IMPORTED` (limits,
  update settings, media storage) and the Site address always stay, and neither they nor owners' settings come in under
  another spelling Windows or macOS reads as theirs (`pathKey()`), such as `content/CODE/head.html`; other files named
  as the site's in another spelling are left out and listed (`other-spelling`), and replacing keeps the site's own copy
  of each. What uses blocks the site lacks is left out, or brought in without them (`withoutMissingBlocks`); missing
  blocks the export installed from Goodfellow's registry are `installable`, and counted present when `installing`. Media
  the export's storage keeps is linked at its address (`withStoredAddresses()`), or listed in the site's storage where
  it's the same. Blocks set as only owners would (`options.ownersOnly`, `ownersOnlyChanges()` against the site's files)
  are noted (`owners-blocks`), and a visit counter's or comments service's script, or another form service, with custom
  code (`code`), and the admin panel's words (`admin-text`). Notes are data the admin panel and `formatSiteImport()` put
  in words.
- **Where:** the Import / Export tab's `SiteImportSection` reads the zip with fflate, unpacking only the export's files
  and none past `MAX_TRANSFER_FILES` or `MAX_TRANSFER_BYTES` (`unzipTransfer()`, which `importSite()` uses too),
  compares media both have by their bytes (`sameMedia`), leaves out what uploads refuse (`uncopied`), re-plans as
  choices change, and publishes everything, with Goodfellow's registry blocks it chose added in the same publish through
  `planBlockChanges()` (only `GOODFELLOW_REGISTRY`, and not where code can't be published from the admin panel: content
  repositories, demos, full-stack sites' code review). `importSite()` in `@goodfellow-cms/core/node` does it on disk for
  `goodfellow import site` and `goodfellow-next import site` (`--take site|export`, `--replace`, `--menus`,
  `--settings`, `--layout`, `--redirects`, `--without-missing-blocks`, `--dry-run`), with the site's blocks from its
  config (`loadTaskConfig()`), leaving out media `unsafeMediaChanges()` refuses.

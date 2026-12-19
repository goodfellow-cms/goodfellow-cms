# Collections and Synced Blocks

Detailed reference for collections, sourced collections, synced blocks, calendars, and collection listings. See
[AGENTS.md](../AGENTS.md) for repo-wide rules.

## Collections

- **Files:** a collection is a folder, `content/collections/<id>/`, holding `_collection.json` (its name, item name,
  fields, optional address pattern such as `/videos/{slug}`, optional sort order, and Puck template) and one
  `<slug>.json` per entry with the entry's `fields`. Every collection has a text field named `title`.
- **Stable names:** like block props, a collection's folder name and its fields' `name`s are what content refers to. The
  admin panel never renames them, and a field's type can't change once published.
- **No stale values:** removing a field or a choice removes it from every entry in the same save
  (`collectionSettingsChanges()`), because the loader rejects values that don't match their field.
- **Addresses:** `allPages()` lists pages and entries' pages together. Use it wherever addresses are served or checked,
  so an entry can never take a page's address or the other way round.
- **Templates:** `{name}` placeholders in any text prop are filled in by `applyEntry()`, escaped in rich text, and in
  fields a block shows as HTML (`metadata: { html: true }`, `isHtmlField()`, which the registry's `custom-html` marks)
  by where each sits in the owners' HTML (`fillHtml()`: escaped as text or as any attribute's value, and in a comment
  with its dashes and `!` as references too, an address at the start of one a browser follows or loads
  (`ADDRESS_ATTRIBUTES`) only where `isSafeUrl()` takes it, and left out in a tag outside a value, an address the owners
  made a script one themselves (`javascript:show('{title}')`, `data:…`), an `on…` attribute, `style`, `srcdoc`, the
  address of code (`CODE_ADDRESSES`: a script's, `<base>`'s), `RAW_TEXT` elements such as scripts and styles, and after
  `<svg>` or `<math>` (`FOREIGN`), read by other rules). Blocks that need the entry itself read `useSite().entry` and
  `useSite().collection`, or Puck's `metadata` in `resolveFields` and `resolveData`. Wrap blocks that only make sense in
  templates in `templateOnly()`, which leaves them out of the page, header, and footer editors.
- **Rich text from entries** is rendered through a hidden `richtext` field that `resolveData` fills in, so it's cleaned
  like any other rich text (see Puck's Rich text). Never render an entry's HTML directly.
- **Markdown items:** a collection with `markdown: { body }` stores items as `<slug>.md`, the body field as the Markdown
  and the other fields as YAML front matter (`parseMarkdownEntry()` and `serializeMarkdownEntry()`, which read none with
  more than `MAX_FRONT_MATTER_ANCHORS` anchors and aliases, `parseFrontMatter()`, as the Markdown import doesn't either;
  the admin panel writes them through `entryFileChange()`, and `collectionSettingsChanges()` converts every item when
  the setting changes). The loaded body is Markdown, not HTML. Entry field renders it with `markdownParts()` rather than
  Puck's rich text, which would drop tables, heading ids, and highlighted code; `markdownToHtml()` is safe by
  construction (HTML is escaped, and only `isSafeUrl()` addresses are kept), so its output is the one entry HTML
  rendered directly. The formatted editor's HTML goes back to Markdown with `editedMarkdown()`, which keeps the original
  when only its spelling would change, and Markdown that `canFormatMarkdown()` rejects is edited as Markdown only.
- **More field types:** `yesno` (`true`, or nothing: `isEmptyValue(false)`), `item` (an item's name, or names with
  `multiple`, of the `collection` it names; `linkedItems()`), `images` (addresses, `imagesOf()`), `file` (an address)
  and `group` (rows of `GROUP_FIELD_TYPES` fields, at most `MAX_GROUP_FIELDS`, `groupRows()`). `entryFileChange()`
  stores values through `cleanEntryValues()`, which drops `false`, empty lists and rows, and a group's values for fields
  it no longer has. `formatFieldValue()` gives items' titles with its `itemTitle` (`itemTitleIn()`), which
  `placeholderValues()` and `applyEntry()` get from their `collections`.
- **Links to items** name items, never addresses, so they're followed by `item-links.ts` in core, not `mapSiteLinks()`:
  `linkedItem()` finds the item a name means, or its translation where the site is shown in one language;
  `moveEntryChanges()` renames links with `changeItemLinks()`; deleting an item takes it out of links
  (`itemLinkRemovalChanges()`, `itemsLinkingTo()`, and the connector's `delete_item`); `collectionsLinkingTo()` keeps a
  collection from being deleted; `checkSite()` reports `missing-item` (`missingItemLinks()`). A field's `collection`,
  like its type, can't change once published. Collection list and loop follow them with `linkedFrom`
  (`ListingSite.entry`), which has no pages of its own, and filter by a `yesno` field with `filterField` alone.

## Collections from other systems

- **Sources:** a collection's items can come from a `CollectionSource` (core's `content/collection-sources.ts`:
  `items()`, giving `SourcedItem`s, an item's file without its `version`, and optional `changed(since)`,
  `SourceChanges`), such as the site's database, while its `_collection.json` (fields, template, address) stays a file
  the admin panel designs. The config's `collections` names each source's module and its options
  (`CollectionSourceConfig`, never imported, since the config loads in the browser, which makes its options public, so
  never secrets), and `describeSite()` puts only the module's name in `goodfellow-site.json`
  (`SiteDescription.collections`). A module's default export makes the source from the options
  (`defineCollectionSource()`, `CollectionSourceModule`), and `collectionSources(config.collections, modules)` makes
  them all, throwing a `CollectionSourceError` for a collection without its module or a module for no collection
  (`checkSourceModules()`, which makes none, so Next.js's `goodfellowPages()` checks as it starts and makes the sources
  only once the site is read, where a source that throws fails only that; `goodfellowApi()` says a missing module
  through its `onError` as it starts and goes on, and makes each collection's alone, with `collectionSource()`, so one
  that's missing or throws fails only its own items, never signing in, publishing, or another's items).
- **Read in as entries:** `withSourcedCollections(content, sources, onProblem)` replaces each sourced collection's
  entries with the source's items, checked as files are (`parseEntryFile()`, languages, addresses `allPages()` already
  has, names given twice), with only the values of the collection's own fields, so a row's other columns never reach
  pages or the content API, leaving out and reporting the rest (a value JSON can't hold too), so one bad row never stops
  the site, and asking every source at once, each on its own (`readSources()`, which wraps each call, so one that throws
  before returning a promise fails only itself, and takes an answer that isn't a list as a failure, a
  `CollectionSourceError`): one that fails shows the items it last gave in this process (`lastRead`), with a problem,
  and one never read fails the site once the others have been asked; entries are marked `Collection.sourced` and have a
  `file` of `sourcedItemFile()` (`source:<id>/<slug>`, `isSourcedItem()`). Use it on the site as loaded with
  `loadSiteContent(files, { sourced })` (`LoadOptions`), or both at once with `loadSourcedContent(files, sources)`,
  which reads sourced collections' `_collection.json` but not their item files, since the source's items replace them,
  before `shownContent()`, wherever pages, feeds, calendars, the content API, or checks are made: `goodfellow build`
  (which closes its sources once done, `closeSources()`, since a database pool would keep it running) and
  `goodfellow dev`, its feeds and calendars too (`loadSourcedSite()` in the CLI's `site.ts`, modules loaded through
  Vite, sources made once for the same module with `keptCollectionSources()`, which keeps only the latest options'
  source for each collection of each site (by its folder) and closes the one it replaces (`CollectionSource.close()`),
  never giving a closed one out again, and `sourcedIds()` for what reads only the files), `goodfellow-next finish`
  (`exportedSite()`, over `loadedSite()`, the site loaded once a process, so a source's warnings come once, and
  `loadCollectionSources()` in `@goodfellow-cms/next`'s `plugins.ts`, with `loadSiteModule()` for the site's own files
  and Node's `import()` for a package's export (`loadSourceModule()`, through a file in `node_modules/.goodfellow/`,
  since a bundle of a package's name alone reads none of the site's files and would be made again on every request),
  reading the config whatever its text says, and each source's items once a process, so every step shows the same, a
  read that fails being asked again; the build record reads the sourced site before `shownContent()`, for its schedules,
  and steps that read only the files use `loadSiteFiles()`, leaving out `sourcedCollectionIds()`' item files, as
  `goodfellow dev`'s redirects and `goodfellowPages()`' `language()` fallback do), `goodfellow due` and
  `goodfellow-next due` (`DueOptions.load`, given `dueSite()` from the CLI's `due.ts` and `@goodfellow-cms/next/export`,
  which load the config whatever its text says, since it can name its collections in any way JavaScript allows, leave
  out only the sources they can't read, with a warning, through `loadReadableSources()`, since the hourly check may not
  have their secrets, and close the sources once read), the admin panel's Version history (`contentWithVersion()`'s
  `sourced`) and Site history, `next dev`'s feeds and calendars (`DevApiOptions.load`, a `SiteLoader`, which
  `sendBuildFile()` takes too, with `readCollectionSources()`, read again each time, whose config and modules
  `loadKeptSiteModule()` gives again without bundling them while no file bundled into them has changed (requests that
  arrive together sharing one bundle), and while their code is the same, keeping one for each module, the latest, so
  `keptCollectionSources()` makes each once and an edited source's old one can go), and Next.js's pages
  (`goodfellowPages(config, { sources })`, `loadSite(root, sources)`, the modules the site's code imports).
  `loadSourceModules()` and `siteModulePath()` in `@goodfellow-cms/core/node` (`node-collection-sources.ts`) load the
  config's sources' modules for the CLI and `@goodfellow-cms/next`, which pass only how a module is loaded.
  `sourceChanges()` turns sources' `changed()` into the pages to render again (for a site's own route to pass to
  `revalidatePath()`, through `goodfellowPages()`' own `sourceChanges(since)`, which asks the sources its pages read, as
  the docs' full-stack page shows, since only the site knows where it keeps each source's `next`), for collections the
  site has settings for (each source asked on its own, one that fails or answers in another shape named in `failed` and
  keeping its place, and the places only of the sources there are now), each changed item's address in each language
  too, for items removed or moved to another language.
- **The admin panel never writes them:** `appApi()`'s `collections/<id>/items` (`AppApiOptions.sources`,
  `goodfellowApi({ sources })`) gives the source's items to anyone signed in, as `sourcedItemsFor()` checks them against
  the collection's settings as published (only its fields' values, groups' rows too, and only items a file could hold),
  or, to owners asking with `POST`, against the settings they send, which may not be published yet, which
  `appServer().sourcedItems()` reads as `Account.sourcedItems`: an owner's admin panel asks each source with its
  collection's settings as the copy of the site being loaded or checked has them (a draft's, or a publish's), so a
  draft's new collection and a publish's new field are read as they'd be published, and anyone else's asks as published,
  since the server refuses their changes to those settings anyway (`askedWithSettings()`, a `SourcesFor` that
  `readShown()` and `checkPublish()` call with the site they read); `AdminProvider` keeps them in `LoadState.shown` (the
  site as visitors see it), which the items list and the template editor's address read, and `checkPublish()` checks
  with (`site.sources`); each source is read on its own (`readSources()` in core), so one that can't be read leaves the
  others' items shown and the rest of the site to edit (`LoadState.unreadSources`, the ids of those that couldn't, never
  for a `SignInError`; `unreadCollections` in the admin context adds every sourced collection where there are no
  sources): its items tab says so with **Try again** (`entries.sourceUnread`), and `checkPublish()` reads again only
  what a publish could change or what couldn't be read as the site loaded (a collection whose `_collection.json` it
  changes, for the site as it is now and as the publish leaves it, at once; one unread at load, once), checking every
  other sourced collection with the items read as the site loaded (`itemsAsSources()`): while a source can't be read, a
  publish that changes its collection's `_collection.json` waits for it (`PublishChecks.unread`,
  `checks.unreadSources`), and any other is checked without its items, leaving alone links that could go to them
  (`withoutUnreadLinks()` and `mayBeUnreadPage()` in core, which the Claude connector uses too); `AdminProvider` loads
  the files without sourced collections' item files too; a new address pattern moves the shown items' pages too, and
  leaves alone links to other sourced pages under them (`collectionSettingsChanges()`'s `shown`, `relinkSite()`'s
  `pages`), while the settings screen refuses one that gives a sourced item another page's address, or that it can't
  move because the source couldn't be read (`collectionSettings.sourceUnread`), and `checkPublish()` names items shown
  now that a publish would leave out, whether the site's checks refuse them or the server leaves them out
  (`PublishChecks.leftOut`, `checks.leftOutItems`); moving a page or an item leaves links to sourced pages under it
  alone too, and links to any address an unread collection's items could have (`movePageChanges()`'s `pages`, a
  `Staying` list or test for `relinkSite()`, `stayingPaths()`), and the address checks count sourced items' addresses as
  taken (`allPages(shown ?? content)`) and refuse any address an unread collection's items could have, unless its
  pattern is only the item's name (`takesAnyAddress()`, `/{slug}`, which would refuse almost every page; the page wins
  over an item there) (`useMayBeItem()`, `address.mayBeItem`), which the editor can publish anyway, since only the other
  system changes them; the editor's frames get `content`, so blocks in the editor don't show sourced items yet, while
  `content` stays the files every change helper writes, since relinking or removing fields would otherwise write sourced
  items to files. `useCollectionSource()` says a collection is sourced, from the description: its items tab lists them
  read-only (`SourcedEntries`), the item editor says where they're changed, and its settings say where they come from.
  Sites without a server show none (`entries.sourcedElsewhere`), and their publish checks leave alone links that could
  go to those collections' pages and item fields naming their items (`checkPublish()`'s `sourced`,
  `matchesAddressPattern()`), since only their builds read the items, while the settings screen refuses a new address
  pattern there (`collectionSettings.sourceElsewhere`), which would leave links at the old one.
- **The Claude connector** has no sources, since it doesn't run the site's code: its tools read through
  `withoutSourcedItems()` (`content.ts` in `@goodfellow-cms/mcp`), so a sourced collection's item files are never read,
  relinked, or written, `get_collection` names where its items come from (`itemsFrom`), `save_item` and `delete_item`
  refuse it, new and moved pages and new items can't take an address its items could have (`refuseSourcedAddress()`),
  `move_page` leaves links to such addresses as they are, and `publish`'s checks load the site with `sourced` and leave
  alone links that could go to its items (`withoutUnreadLinks()`), as a static site's admin panel does.

## Synced blocks

- **Files:** a synced block is `content/synced-blocks/<name>.json` (`SYNCED_BLOCKS_DIR`, `syncedBlockFile()`, content
  kind `synced-block`, `syncedBlockFileSchema`: `title` and Puck `data`), with `<name>.<code>.json` a language's own
  version, loaded into `SiteContent.syncedBlocks` (`SyncedBlock`). Its name, like a block's prop, is what content refers
  to: the admin panel never renames it, only its title.
- **Placing:** the built-in `SyncedBlock` block (`SYNCED_BLOCK`, its `block` prop `SYNCED_BLOCK_PROP`, a text field in
  the description so tools write names, which `resolveFields` turns into a choice from `metadata.syncedBlocks`) places
  one on pages, templates, headers, and footers. It renders nothing and has no Style (`createPuckConfig()` leaves it
  unwrapped): `expandSyncedBlocks()` (core's `content/synced-blocks.ts`) puts its blocks in its place, ids prefixed with
  the placement's, in the page's language, before `applyEntry()`, in `preparePage()`, `prepareLayout()`,
  `blockWithPages()` and the item editor's preview, so everything after sees ordinary blocks; the content API and apps
  never see one. A synced block can't place another (`createPuckConfig(config, "synced")` and
  `describedConfig(…, "synced")` leave the block out, `checkPuckData()` refuses it, expansion drops it).
- **Checks and links:** `syncedBlockProblems()` gives `missing-synced-block` (a name the site lacks, or none) and
  `nested-synced-block` errors in `checkSite()`; `mapSiteLinks()` visits synced blocks, so their links are checked and
  relinked; `blockUses()` counts them (`BlockUse` `synced-block`); `syncedBlockUses()` lists where one is placed, and
  deleting one is refused while it's used. Limits put them under `layout` (`layoutFileLanguage()`).
- **The admin panel:** the Synced blocks screen and editor (`synced-blocks-screen.tsx`, `#/synced-blocks`,
  `syncedBlockEditorHref()`, `PuckEditor`'s `synced` kind), **Save as synced block** and **Detach** in the page editors'
  header (`SyncedBlockButtons`, the latter an `EditorChange` `detach`, `withBlocksInPlace()`), and the canvas drawing
  each placement read-only with **Edit synced block** (`withSyncedBlockDrawing()` in `frame/synced-block.tsx`). Version
  history covers them (`VersionSubject` `synced`).
- **Elsewhere:** the Claude connector's `list_synced_blocks`, `get_synced_block`, and `save_synced_block`; WordPress
  imports synced patterns pages place as synced blocks (`WordPressSite.syncedPatterns`, the `synced` `Part`,
  `PageBlocksOptions.synced`), and exports them as `wp_block` items placed with `<!-- wp:block {"ref":…} /-->`.

## Calendars

- **Events** are a field type, `event` (`EventValue` in `@goodfellow-cms/core`'s `calendar.ts`): `start` and `end` as
  the site's wall-clock times (`YYYY-MM-DDTHH:MM`, or `YYYY-MM-DD` all day) in `content/site.json`'s `timeZone`, and an
  optional `repeat`. Do date arithmetic on wall-clock values as if they were UTC (`wallClock()`), so a weekly 9:00 stays
  at 9:00 across daylight saving changes; only `zonedInstant()` and `zonedTime()` turn them into instants.
  `occurrences()` expands repeats, skipped dates, and `until` with ical.js (Mozilla's iCalendar library), from the same
  `RRULE` that `repeatRule()` writes into calendar files, so the site and other calendars agree; `shownOccurrence()` is
  the next one, which Entry field, placeholders, and Collection list show. "Today" is `todayIn(settings.timeZone)`, and
  pages are rebuilt overnight when what they show by it changes (see Nightly builds).
- **Calendar collections** name their event field in `_collection.json`'s `calendar` (with optional `place` and
  `summary`). `calendarFiles()` (`content/calendars.ts`) writes each as `/calendars/<id>.ics` and each event as
  `/calendars/<id>/<slug>.ics` (`calendarFile()` in `ics.ts`, written with ical.js, with a `VTIMEZONE` it works out from
  `Intl`, using yearly rules where the zone's changes follow them, since ical.js can't describe a zone from its name).
  `goodfellow build` writes them, `goodfellow-next finish` writes them into a Next.js export, and the dev API serves
  them (`sendBuildFile()`, which serves feeds too), which `goodfellow dev` uses directly and `withGoodfellow()` rewrites
  `/calendars/*.ics` to in `next dev`. Builds stamp each calendar file's events with when it last changed
  (`calendarFiles()`'s `stamp`, `calendarStamp()`, a `CalendarStamp` by collection and language, or by event: the later
  of `sourceDate()` in `@goodfellow-cms/core/node`, which is `SOURCE_DATE_EPOCH`, else the latest commit's time, the
  content repository's too, and the last `showFrom` or `hideAfter` that came due of an event the file has or had, read
  from the site as loaded, since `shownContent()` takes hidden items out; each time read as `shownContent()` reads it,
  and every item in a site in one language's one file; schedules of items that aren't events, or that hide them before
  they show them, change nothing), so building the same files in the same year writes the same calendars, and one
  calendar's schedules leave the others as they were (the `VTIMEZONE` covers the years around the build's, so calendar
  apps always have this year's rules, and it can change at New Year in UTC, or with Node.js's time zone data), except a
  collection from another system (`Collection.sourced`), stamped as it's written, whose items' schedules count for
  nothing, and a site with neither `SOURCE_DATE_EPOCH` nor a git history, stamped with the build's time. Links to them
  carry `download`, so `SiteLink` never treats them as pages.
- **Month pages:** a Calendar block set to a month at a time gives its page a page for each month around today's,
  through `withPages()` (see Showing collections); `useSite().view.month` says which.
- **Other calendars:** a Calendar block's `feed` is read in `resolveData` only where pages are built
  (`typeof document === "undefined"`), never in the editor, since most calendars don't allow browsers' requests and
  their events aren't content. Builds run on CI's and developers' computers, so it, and anything else a build reads from
  an address editors give (the registry's `feed-list`), is read with `readRemoteText()` (core's `hosts.ts`): `https://`
  only, never `isPrivateHost()`'s addresses, each redirect checked the same way, and no more than its limit read.
  `readCalendar()` reads feeds with ical.js, which follows their repeats, `EXDATE`, `RDATE`, `RECURRENCE-ID`, and
  `DURATION`; it adds a `VTIMEZONE` from `Intl` for zones a feed names but doesn't describe, leaves out cancellations,
  and moves times into the site's zone. ical.js moves a yearly February 29 to March 1 in other years, so `repeatRule()`
  and `keepLeapDay()` spell such rules out (`BYMONTH=2;BYMONTHDAY=29`). It follows no more than `MAX_FEED_STEPS` repeats
  from one file, events that don't repeat first, then repeating ones by `repeatCost()`, cheapest first, and keeps its
  earliest `MAX_FEED_OCCURRENCES` occurrences, and `fetchFeed()` keeps up to `FEED_CACHE_SIZE` feeds for
  `FEED_CACHE_MS`. Each event is made with no exceptions given, since ical.js would otherwise look through the whole
  calendar for each one, and a changed occurrence goes only to the first repeating event with its UID. A feed that
  can't be read leaves the page without it, with a warning.
- **The admin panel** edits events with `EventField` (`event-field.tsx`), which the AI assistant fills in through the
  `event` hint (`AiFieldHint`): `start` and `end`, checked with `eventValueProblem()`, while `toValues()` keeps the
  event's `repeat`, or the whole event where the new times don't fit it. New collections can start from
  `newCollectionSettings({ kind: "events" })`, which also sets the site's time zone to the computer's if it has none.

## Showing collections

- **Pages blocks add:** `withPages(block, pages)` in `@goodfellow-cms/core` (`content/site-pages.ts`) lets a block give
  the page it's on pages of its own: each `PageVariant` is a `suffix` after the page's address, a `title` added to the
  page's, and what it shows (`month`, `page`, `choice`). `sitePages(content, today, config.blocks)` finds the first
  block on each page that adds any, in the order it's shown, and adds its pages, never taking an address `allPages()`
  has; each gets `Page.view` (`PageView`: the block's id, the page it's on, and what it shows), which preparation passes
  to `useSite().view`, and the page it's on gets one too, without the rest. A block links to its pages only when
  `view.block` is its own id, so a second block on the page shows its first page, unlinked; the editor and the Settings
  and Version history previews give the page the build's view with `pageView()`, so they show the same, and a block that
  would have pages but doesn't says why in the editor (`pagesNotice()`). Builds, `goodfellow dev`, and Next.js's routes
  use `sitePages()`; addresses are still checked with `allPages()`. Added pages (`isAddedPage()`) aren't in the site's
  search, and keep their own canonical address.
- **Lists:** Collection list and Collection loop share `listing.tsx` in `@goodfellow-cms/blocks`: `selectedEntries()`
  filters and orders, `listingPages()` is their `withPages()` function (later pages as `page/2`, a page for each choice
  as `<field>/<choice slug>` from `choiceSlug()` of the choice's value, with their own later pages), and
  `currentListing()` gives what a page shows. Stored props can predate a setting, so every function there fills in
  `listingDefaults` first.
- **Tags:** the `tags` field type holds a list of its `options`' values (`choicesOf()`, `hasChoice()`, `isChoiceField()`
  cover it and `select`). Removing a choice removes it from every entry's tags (`collectionSettingsChanges()`). The
  entry editor saves tags in the collection's order. The AI assistant fills them in through the `choices` hint.
- **Repeating blocks:** `repeatsForEntries(block, { design, items, entries })` in `@goodfellow-cms/react` (`entry.ts`)
  makes a block repeat its `design` slot once for each entry `entries()` picks: `preparePage()` (`expandEntryLoops()`)
  puts a copy of the block for each entry in its `items` slot, with `item` (a `LoopItem`) set, the entry's values filled
  in by `applyEntry()`'s rules and ids of their own, before `resolveData` runs. It happens only where pages are
  rendered, never in the editor, so copies are never saved. The Image block shows a placeholder such as `{photo}` as a
  box, since the editor shows the design unfilled.

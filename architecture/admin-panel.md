# Admin Panel and Demo Mode

Detailed reference for `@goodfellow-cms/admin` internals and demo mode. Read
[packages/admin/AGENTS.md](../packages/admin/AGENTS.md) first for package invariants.

## Admin panel

- **Text:** every string goes through `useStrings()` and the table in `packages/admin/src/strings.tsx`. A test fails if
  any string uses git terms, in any language Goodfellow ships; sites' own languages (see below) aren't held to it.
- **Languages:** the admin panel speaks the languages in `ADMIN_LANGUAGES` (`admin-language.ts`): each editor's choice,
  kept in `localStorage`, else the browser's first one it speaks (`browserAdminLanguage()`), else English, set with the
  header's language menu (`LanguageMenu`) and on `<html lang>`. Each language but English is `languages/<code>.ts`
  (`AdminText`: `strings`, the whole `Strings` table with the same `{placeholders}`, Puck's `dictionary` as `puck`, and
  blocks' `labels` by their English wording), loaded only when chosen, so a new string needs its translation in every
  language in the same change, which the tests and the `Strings` type enforce. The page gives frames the table, Puck's
  dictionary, and the labels in `init` (`FrameInit.puck`, `.labels`, `EditorTextContext` in `editor-text.ts`, which
  frames import in place of `admin-language.ts`), so frames never bundle a language; the editor's frame puts the labels
  in place of the English with `withLabels()` (`frame/labels.ts`: blocks' names, groups, settings' labels, choices, and
  placeholders, `resolveFields`' too, never props or values), which a test keeps complete for the built-in blocks. The
  `Admin` component's `strings` go over the chosen language's. Content the admin panel writes in words, such as
  WordPress imports' collection names and commit messages, follows the editor's language.
- **Sites' own languages:** a site can have the admin panel in any language in `content/admin-text/<code>.json` (core's
  `content/admin-text.ts`: `adminTextFileSchema`, content kind `admin-text`; `strings`, `puck`, and `labels`, each
  entry's `text` with `source`, `englishHash()` of the English it was made from, and `reviewed`), which
  `isSettingsPath()` keeps to owners. `composeAdminText()` (`admin-language.ts`) lays a file over Goodfellow's own
  translation, where it ships one, over the English, checking every string as it's used (`adminTextTable()`,
  `adminTextOverlay()`, `adminTextProblem()`: not empty, not past `MAX_ADMIN_TEXT_LENGTH`, and the English's
  `{placeholders}`, never the words a translation chooses, git's included), and puts the English after the site's words
  for `showsEnglish()`'s strings (signing in, tokens, owners', plugins', and what can't be undone). Builds publish the
  files beside the admin panel (`publishedAdminText()`, `ADMIN_TEXT_INDEX`, `writeAdminText()` in
  `@goodfellow-cms/core/node`, run by `goodfellow build` and `goodfellow-next finish`, into `public/admin/text/` with
  `--server`), which `usePublishedAdminText()` reads before sign-in; once the site loads, `Shell` reads the site's own
  (`readAdminText()`, which leaves out files it can't read rather than throwing) with each revision, which win.
  `useAdminLanguages()` gives the menu Goodfellow's and the site's languages; a language only the site has waits for the
  site's list before falling back to the browser's.
- **Translating them:** Site Settings' Admin panel languages screen (`admin-languages-screen.tsx`) adds a language and
  translates it with the AI service the editor chose (`useAiService()`, shared with the AI panel, and its
  `ServiceSettings`): `adminTextSources()` (`admin-text-sources.ts`, no React) lists every English string, by
  `sourceKey()` (`strings:`, `puck:`, `labels:`), from `defaultStrings`, `PUCK_ENGLISH` (`languages/en-puck.ts`, Puck's
  own English for the keys Goodfellow translates, which Puck doesn't export and a test keeps the same as the Spanish
  table's keys) and the site's blocks' labels (`labelSources()`, from the description, with the Spanish labels' keys for
  the built-in groups); `sourcesToTranslate()` picks what's missing, unusable, or (on request) outdated;
  `translateAdminText()` in `@goodfellow-cms/ai` (`admin-text.ts`: `adminTextRequest()`, `ADMIN_TEXT_BATCH` at a time,
  `ADMIN_GLOSSARY`'s terms first so later batches are told their words, every answer checked with
  `readAdminTextAnswer()`) stops at the first failure keeping what came back; and `withTranslations()` writes it with
  each string's `englishHash()`, published at once, even part way. `languageStatus()` counts what each language says.
- **Editing them:** each language opens at `#/settings/admin-languages/<code>` in `AdminTextEditor`
  (`admin-text-editor.tsx`): `filterSources()` searches and narrows by `SourceFilter`, edits are kept as
  `AdminTextEdit`s until **Publish**, which `withEdits()` writes (today's English's hash, `reviewed` as marked, emptied
  ones taken out), and a string `adminTextProblem()` refuses keeps Publish off. Goodfellow's own languages open the same
  way, their files (`en.json`, `es.json`) holding only what the owner changed over Goodfellow's words, which the editor
  shows as each box's placeholder (`shippedDefaults()`); they aren't listed among the site's languages, and
  `composeAdminText()`'s `english` leaves the English off English's own changed words, but keeps Goodfellow's own
  English for `showsEnglish()`'s strings, which nothing beside them would show had changed.
- **Language packs:** the admin panel's text in one language as an npm package with no code,
  `goodfellow-language-<name>` (`isLanguagePackName()`, `LANGUAGE_PACK_KEYWORD`) holding `goodfellow-language.json`
  (`LANGUAGE_PACK_MANIFEST`, `languagePackManifestSchema` in core's `content/language-packs.ts`: a language's file with
  its `code`, never `en`, the admin panel's own), found and read like themes (`searchLanguagePacks()`,
  `languagePackReleases()`, `chooseLanguagePackRelease()`, `fetchLanguagePack()` in `language-packs.ts`, over
  `npm-packages.ts`). `planLanguagePack(code, file, pack, { replaceOwn })` writes the language's file with no network
  access: the file's `pack` names the release, and each string it wrote carries `pack`, `englishHash()` of its text, so
  `fromLanguagePack()` tells what nobody has changed since, which an update or removal (`pack` undefined) replaces or
  takes out, keeping the rest as `kept` (or listing it as `replaced` with `replaceOwn`), and deleting a file left empty.
  `withEdits()` and `withTranslations()` keep both marks. The Admin panel languages screen's `LanguagePacks`
  (`language-packs.tsx`) searches only when asked, and installs, updates, and removes them through `publish()`; nothing
  updates them by itself. Packs' own tests read the admin panel's English from `@goodfellow-cms/admin/text`
  (`src/text.ts`, an entry of its own that draws nothing: `goodfellowAdminTextSources()`, `BUILT_IN_LABELS`,
  `languageStatus()`, `sourceState()`). None live in this repository: Goodfellow's own, French, is
  `goodfellow-cms/goodfellow-language-fr`, the example the docs' Languages page points publishers to. Tests use
  `fakeLanguagePacks()` and `sampleLanguagePackFiles()` from `@goodfellow-cms/core/testing`.
- **Saving:** build file changes with the helpers in `packages/admin/src/changes.ts`, so files are always written in
  canonical form, and publish them through `useAdmin().publish()`, which passes the revision the editor loaded. After a
  `ConflictError`, the editor's **Reload** opens Puck again with what was reloaded (`EditorOpen.reopened`, which
  remounts it) and takes that as what's published, keeping the editor's own data for **Put my changes back**, so
  publishing again never puts the old version back over someone else's. What the editor's frame hands back passes
  `checkPuckData()` (core's `content/edited-data.ts`: plain JSON, and only the site's blocks, in slots and drop zones
  too) before it's published, as editor plugins' passes `checkEditedData()`.
- **Someone else's publishes:** `useNewerSite()` (`live-changes.ts`) asks the store open (the live site's, or the
  draft's) for `latestRevision()` about once a minute while the tab is shown (`LATEST_CHECK_INTERVAL`), and as it's
  shown again, never while this editor is publishing (`writing`), and `newerSite()` keeps of `changedPaths()` only what
  `isEditablePath()` takes, so a nightly update says nothing; `useAdmin().newer` is what it found. `PuckEditor` says
  when the files it publishes are among them (`changesAny()`, any where the store can't say which), with **Load their
  version** (the conflict's own Reload) or **Keep editing**, and registers with `useTellsOfNewer()`, so `NewerBanner`
  (`admin.tsx`) says it only on other screens, with **Show their changes** (`loadNewer()`, which starts screens again).
  Stores where nobody else publishes, the development servers', and kept drafts' leave `latestRevision()` out, which
  turns it off; the development servers' revision counts code a developer edits too.
- **Kept changes:** `PuckEditor` keeps what's edited and unpublished in IndexedDB as typing stops (`kept-edits.ts`:
  `editKeeper()`, a `KeptEdit` by `keptEditKey()` of the site, the login signed in, what's edited and the draft, with
  what was published when it started), and offers it back when the same thing opens again, saying when someone has
  published since; what it puts back passes `checkPuckData()` first, since the site's pages can write the admin panel's
  storage where it shares their address. It's removed once published, added to a draft, or undone, after
  `KEPT_EDIT_DAYS`, and on signing out (`forgetKeptEdits()`, in the account menu), never when a sign-in runs out, which
  is when it's needed; it's offered back only to the same login. AI keys go on signing out, and whenever a sign-in error
  ends the sign-in (`forgettingAiKeys()`). Forms elsewhere don't keep theirs.
- **Local backend:** `@goodfellow-cms/admin/dev` (`localStore()`) is imported only by the dev server's admin entry, and
  by `GoodfellowAdmin` behind a `process.env.NODE_ENV === "development"` check that `next build` removes. Never import
  it from anything a build includes; a test checks the Next.js export doesn't contain it.
- **Navigation:** link between screens with `AppLink`, which asks before leaving unpublished changes. Screens with
  unpublished changes call `useUnsavedChanges()`.
- **Tab icon:** the admin panel shows the site's icon, as its pages do: `showSiteIcon()` (`site-icon.ts`) sets it once
  the site has loaded, from the repository if the live site doesn't have it yet, and the admin page's HTML names it
  beforehand (`adminHtml()`'s `icon` in `goodfellow build` and `goodfellow dev`; `adminMetadata()` from
  `goodfellowPages()` in the Next.js starter's `app/admin/layout.tsx`).
- **Blocks' notes** in the editor link to where they're fixed with `useSite().adminLink(place)` (an `AdminPlace` such as
  `"forms-settings"`), which only the editor supplies: spread its props onto an `<a>`. It registers the link with Puck's
  `registerOverlayPortal()`, so it takes clicks through Puck's overlay, and asks the admin panel's page to go there (the
  frame's `navigate` request, only `#/…` addresses), which asks first about unpublished changes. Site Settings scrolls
  to a section of its General tab named in the address (`#/settings/general?section=forms`, `SETTINGS_SECTIONS` in
  `router.tsx`).
- **Free services:** Site Settings' General tab starts with a card for each service with a free plan the site can set up
  (`FREE_SITE_SERVICES` in `free-services.tsx`: forms, comments, visit counts), saying whether its settings have it
  (`freeServicesSetUp()`) and linking to where it's set up. A new one goes there.
- **Site Settings' sidebar:** `SettingsLayout` (`admin.tsx`) shows every Site Settings tab beside `SettingsSidebar`
  (`settings-sidebar.tsx`): the form's tabs, which share one Publish and plain links, then, after a divider, the screens
  of their own, through `AppLink`, then, after another, plugins' screens (see Plugins). Each has a `lucide-react` icon
  (the version sites already include), and each screen's heading is its tab's name. Collapsed (remembered in
  `localStorage`, and always in windows narrower than 720px), the names become tooltips beside the icons, which fade and
  slide in, without the slide for reduced motion. A new tab goes in `FORM_ITEMS` or `SCREEN_ITEMS` and in
  `SettingsLayout`.
- **Drafts:** the editor's **Add to draft** (`publish(changes, message, { draft: true })`) starts a draft, and while one
  is open (`useAdmin().drafts.current`) every publish goes into it: `AdminProvider` reads, loads, checks, and writes
  through the draft's `store` (`content`), and the string table's `publish.button`, `publish.publishing`, and
  `publish.done` become the `draft.*` ones. `DraftBanner` (`admin.tsx`) shows it on every screen, with **Publish all**
  (`drafts.publishAll()`: `checkPublish()` of all its `changes()` against the live site as it is now, then
  `Draft.publish()`), **Submit for review**, **Discard draft**, and **Back to the live site**, or offers to open the
  drafts `list()` gives, other editors' and Claude's included. The draft a browser works in is remembered in
  `localStorage` (`rememberDraft()` in `drafts.ts`) and opened again (`restoreDraft()`, which forgets it only where the
  list came back without it, not where listing or opening failed, as when a sign-in ran out); opening or leaving one
  counts in `LoadState`'s `view`, which keys the screen so forms start again from what's loaded. What a browser keeps
  about drafts is kept under `draftKey()`: the site's address and, where someone signed in, their login in lower case,
  so someone else signing in on the same browser never opens another person's, however the sign-in before theirs ended;
  where the host keeps the drafts on branches, the draft remembered under the site's address alone from before is
  carried over to whoever signs in (`rememberedDraft()`'s `shared`). Backends without `drafts` (full-stack sites'
  `appServer()`, demos, the local backend) keep one draft in the browser with `keptDrafts()` (core's `kept-drafts.ts`,
  over the live store, kept by `browserDraftKeeper()` in IndexedDB, whose keeper for a person forgets everyone else's
  drafts on the site as it's made, leaving other sites' and what's kept for nobody (no sign-in, or from before keys had
  a person) alone, and records them as the site's last sign-in (`signedInKey()`), which keepers made for anyone else
  before check in the transaction they write in and keep nothing after, and forgotten on signing out with
  `forgetBrowserDrafts()`, which marks the table until it's emptied, so a keeper made later shows and keeps nothing
  until it has emptied it, and changes `SIGN_OUT_KEY`, and the table's own `SIGNED_OUT` record in the transaction that
  empties it, which keepers read in a turn they ask for as they're made and check in the transaction they write in, so a
  keeper another tab made before keeps nothing after, even where local storage is full, refusing such a save with a
  `DraftError` (`not-found`) rather than reporting it saved, each reading and writing the table only in its turn
  (`inTurn()`), as kept changes are, and says where it could neither empty the table nor mark it and tell other tabs,
  which the account menu's sign-out tells the person (`account.draftsKept`)), which can't be submitted for review, and
  catches someone else's change to its files with `changedPaths()` from the revision it started at, or else by keeping
  each file as it was. Vercel's `vercel.ts` turns off previews of `goodfellow-draft-*` and `goodfellow-task-*` branches
  (`git.deploymentEnabled`), as the Next.js starter's `vercel.json` does (`VERCEL_JSON` in `NEXT_SITE_FILES`, so updates
  add it to older Next.js sites), since a preview would build what's submitted for review with the project's secrets;
  Cloudflare Pages has it in its setup steps.
- **Published:** "Published." shows just under the Publish button with `PublishedNotice` (in `ui.tsx`, inside the
  button's `gfa-header-actions`), placed on the screen since editors' headers clip what hangs below them, and goes after
  a few seconds or as soon as the screen has unpublished changes again.
- **Status messages:** messages that appear after something happens, such as "Published." or "Loading…", are drawn with
  `StatusMessage` (or `useStatus()`, as `PublishedNotice` does) from `announce.tsx`, never with `role="status"`, since
  some screen readers don't read a status element that mounts already holding its text (a test fails if one is left).
  Each stays where it's seen, and its words, without its buttons or fields, go to the `LiveRegion` that `Shell` and
  the editor's frame draw for as long as they're open, when it appears and whenever they change. Each `Dialog` draws
  its own region, since an open modal dialog makes the rest of the page inert, and messages go to the region in the
  dialog opened last. Messages that come at once are said together; a hidden copy, as Puck draws of its fields, says
  nothing until it's shown, and a message that goes before it's said isn't said late. A message that goes or empties
  takes its words out of the regions too, once every message said with it has gone, so they don't hold a message that's
  no longer on screen. A message drawn in the same render as a region uses it; where no live region is listening once a
  message is first drawn, as in unit tests, it keeps `role="status"`. End-to-end tests find messages with
  `statusMessages()` and their words with `shown()`, which leaves out the live regions' copies.
- **Dialogs:** draw every modal with `Dialog` (`ui.tsx`), whose buttons can take it off the page by changing state. It
  closes itself as it goes, since browsers give focus back only when a dialog closes, and puts focus on the screen's
  heading (`focusScreenHeading()`) where what opened it went too. Escape asks before losing typed text; pass `changed`
  for changes that aren't typed. Every dialog has a button that closes it, since touch screens have no Escape.
- **Keyboards:** draw tabs with `Tabs` (`ui.tsx`). A list whose rows can be removed or moved calls `useKeptFocus()`
  (`kept-focus.ts`), so focus goes to what's now in a removed row's place and follows a moved one, and names each row's
  buttons by the row ("Remove About us"). A field that listens for Enter, Escape, or the arrow keys lets go of the ones
  that are part of composing a word, as in Japanese (`isComposing()` in `composing.ts`).
- **Text sizes** in `styles.css` and `plugin.css` are in rem, so they follow the browser's own text size (tested). The
  root's is fixed at the browser's, since CSS that blocks import loads in the editor's frame unscoped.
- **The site's host:** `useOutsideHost()` (`site-host.ts`) reads the site's setup files at the loaded revision with
  `versions.readAt()`, since `read()` covers only the editable folders on GitLab, and gives `outsideHost()`'s answer,
  for the Domain screen's explanation and the media library's note on videos on Cloudflare (`isCloudflare()`: Pages or
  Workers).
- **Previews:** previews are render frames (`PreviewFrame` in `preview.tsx`, given a `RenderShow`: the site as it would
  be and the page's address), styled there by `usePreviewStyles()`: the site's CSS plus the theme and custom CSS being
  edited, with `@tailwindcss/browser` generating classes the compiled CSS doesn't have yet. It also keeps media showing
  (see Media).
- **Testing Puck:** Puck is in the editor's frame, which tests reach with `editor(page)`, and its canvas with
  `canvas(page)` (`e2e/tests/helpers.ts`); the header, Publish, and the AI panel are in the page (`.gfa-editor-header`).
  Puck renders hidden copies of its fields, so tests select visible ones (`:visible`) and click blocks through their
  `[data-puck-component]` handle.
- **Fonts:** Site settings offers the families in `src/google-fonts.ts`, which
  `pnpm --filter @goodfellow-cms/admin update-fonts` (`scripts/google-fonts.mjs`) writes from Google Fonts' list; commit
  what it writes. The list is loaded only when a font picker opens. Picking a font also saves its category
  (`theme.fonts.headingCategory` and `bodyCategory`), which `themeToCss()` turns into a fallback stack of the same kind.
  Builds put size-matched stand-ins before that stack with `fontStandIns()` (`node-fonts.ts` in
  `@goodfellow-cms/core/node`), which uses Fontaine's `getMetricsForFamily()` and `generateFontFace()` (not its CSS
  plugin, since Google's stylesheet isn't the site's CSS): each computer font gets a stand-in of its own name, so the
  browser tries each in turn, and Liberation's fonts use the measurements of the fonts they're made to match. Next.js
  sites get them from `withGoodfellow()`, which works them out as `next build` loads the config and passes them through
  the env (`GOODFELLOW_FONT_STAND_INS`, `BuiltFontStandIns`, read where they're for the theme's fonts), so a full-stack
  site's server never bundles Fontaine's measurements, the largest thing it would; `next dev` works them out as it
  renders. Both renderers preload the text font's 400 and the headings' 700 latin files with `fontPreloads()`
  (`fonts.ts` in core), given `readStylesheet` from `@goodfellow-cms/core/node`, which reads Google's stylesheet once
  per build and gives nothing when Google can't be reached (it and `readFontFile` ask again after a failed connection, a
  timeout, or a 429 or 5xx, `fetchFontsAsset()` with `FONT_RETRY_DELAYS_MS`, since `next build` asks from several
  processes at once and one failure leaves every page's fonts with Google); Next.js adds them with React's `preload()`,
  which keeps one of each. Builds then copy the fonts into the site (`selfHostFonts()` in `@goodfellow-cms/core/node`,
  run by `goodfellow build` and `goodfellow-next finish`): `selfHostedFonts()` reads the stylesheet and every font file
  it names into `FONTS_DIR` (`fonts/google/`, the stylesheet named by its hash, with addresses relative to it), and
  `withSelfHostedFonts()` points every built page and Next.js payload at them, under the base path. Renderers write no
  preconnects to Google, since Next.js would put its own back from its payload in the browser, and keep writing Google's
  addresses, so both builds' HTML stays the same and `goodfellow dev` and `next dev` load from Google; where Google
  can't be reached, or any file fails, pages are left as rendered (`buildNotes()` says which). Each build keeps the
  files it read in the build cache's `fonts/` (`cachedFontReaders()`, in `buildCacheDir()`'s folder beside the photos'
  copies), font files by their address, which names their version, so later builds read them from there, and the
  stylesheet, asked for every time and used from there only where Google can't be reached; what no build has used for
  `FONT_CACHE_DAYS` goes, by age alone, since `next build` keeps the same files from several processes at once. Next.js
  can't change a full-stack site's pages once it has rendered them, so `withGoodfellow({ server: true })` copies its
  fonts into `public/fonts/google/` as `next build` loads the config (`hostFonts()`) and passes where they are through
  the env as `GOODFELLOW_FONTS`, which Next.js writes into the renderer's code, so pages rendered while it builds and
  while it runs both point at them (`withSelfHostedFonts()`).
- **Own fonts:** `content/site.json`'s `theme.fonts.custom` (`CustomFont`s in core's `custom-fonts.ts`: a family, its
  category, and its WOFF2 files, each a `CUSTOM_FONT_ADDRESS` in `FONTS_MEDIA_DIR`, `public/media/fonts/`, with a
  weight, or a variable font's range to `weightTo`, and a style; at most `MAX_CUSTOM_FONTS` of `MAX_FONT_FILES`) lets
  `heading` and `body` name fonts an owner uploaded, which are kept in the site, never a media storage plugin's, since
  browsers load fonts from another address only with headers static hosts can't send. `themeToCss()` writes their
  `@font-face` rules (`customFontFaces()`, with the base path its `base` gives, which `goodfellow build` passes in
  `PageAssets.base` and Next.js's layout from `basePath()`, since `applyBasePath()` doesn't reach CSS),
  `googleFontsUrl()` leaves their families out, both renderers preload the text's 400 and the headings' 700
  (`customFontPreloads()`), and `fontStandIns()` measures them from their files with Fontaine's `readMetrics()` given
  the site's `root` (`PageAssets.root`). The admin panel's frames can't load the site's files (their origin is `null`),
  so they ask `themeToCss()` for no `@font-face` (`fontFaces: false`) and add each font from its bytes with
  `installCustomFonts()` (`custom-font-faces.ts`, through `MediaPreviews.bytes()`), editor plugins' frames too
  (`PluginEditorStyles.customFonts`). The Colors & fonts tab's `OwnFonts` and its Add a font dialog (`own-fonts.tsx`)
  check each file (`isWoff2()`, `MAX_FONT_BYTES`, and a `FontFace` load), guess its weight, style, and family from its
  name (`guessFontFile()`, `guessFontFamily()`), name it with `fontFileName()`, ask the owner to confirm the font's
  license allows websites (with an `InfoBubble` linking to the docs, `docsLink()`), and put it in the tab's draft with
  its bytes, which the tab's Publish writes with `customFontFileChanges()`, taking removed fonts' files out in the same
  commit; `FontPicker` lists them first (`own`). WOFF2 is media kind `font`, which uploads refuse (`UploadError`
  `font`), `safeMediaChanges()` and `unsafeMediaChanges()` take only in the fonts folder and by their bytes
  (`isSafeFontFile()`), and the media library leaves out. `mapSiteLinks()` visits their files, so a missing one is
  `missing-media`. Themes can't bring them (`themeManifestSchema` refuses `custom`) and `planTheme()` keeps them; the
  Claude connector's `update_settings` keeps them as they are. Tests read `packages/core/test/fonts/inter-sample.woff2`,
  a subset of Inter under the SIL Open Font License (`OFL.txt` beside it).
- **Undo:** forms with their own history use `useHistory()` from `history.ts`, which joins typing in one field into one
  step and handles Ctrl+Z outside text fields.
- **Keyboard shortcuts:** `shortcuts.ts` (no React, frames use it too) says which key presses are shortcuts
  (`shortcutFor()`, `isTyping()`): Ctrl/⌘+S `save`, Ctrl/⌘+K `goTo` even while typing, Ctrl/⌘+Z, Shift+Z and Y `undo`
  and `redo`, and `?` `help`, outside text fields. `ShortcutsProvider` (`shortcuts-provider.tsx`, around the screens in
  `Shell`) opens the Go to box (`goToPlaces()`, `findPlaces()`, with `SETTINGS_ITEMS` from `settings-sidebar.tsx`) and
  the list of shortcuts, and runs what the screen showing registers with `useShortcutHandlers()`: `PuckEditor`'s `save`
  only ever adds to a draft (`onPublish(true)`), never publishes, so an unfinished page doesn't go live by accident. The
  editor's frame passes on only `FORWARDED_SHORTCUTS`' names (the `shortcut` request, which the page answers only for
  editor frames, `isForwardedShortcut()`, through `runShortcut()`), never what was typed; Puck undoes and redoes in the
  frame itself. Plugins' editor frames don't pass them on.
- **Narrow windows:** at 720px and below, the header keeps the site's name, the deploy status, `DarkModeSwitch`, and a
  menu button, and `.gfa-topbar-menu` (the links, View site, and the account, in the header itself in wider windows,
  through `display: contents`) opens under it (`useTopbarMenu()` in `admin.tsx`, closed by choosing a link, another
  screen, Escape, or a click elsewhere).
- **Colors:** style the admin panel with its `--gfa-*` tokens, each written `light-dark(light, dark)` in `styles.css`,
  never fixed colors, so dark mode works. `theme.ts` keeps the editor's choice (`data-gfa-theme` on the page, or the
  computer's setting), which the header's dark mode switch sets with `setDarkMode()`, back to the computer's setting
  when that's what it gives; `styles.css` gives Puck's palette dark values too. Code editors use `CodeEditor`
  (CodeMirror, loaded when shown). Site previews keep the site's own colors.
- **Dev server watching:** `content/` and `public/media/` are excluded from Vite's watcher, because Tailwind's Vite
  plugin reloads every open page when a file it scans changes. That would reload the admin panel on every publish.
  `content/` is watched separately, and `goodfellow dev` serves `/media/` from disk itself.

## Demo mode

- **Turned on only in the config** (`demo: true`). Nothing in the admin panel may change it, or `goodfellow.config.tsx`
  at all.
- **Content:** builds write `demoContent()` to `DEMO_CONTENT_PATH` (`admin/demo-content.json`): `goodfellow build`
  beside the admin panel, Next.js through the starter's `app/admin/demo-content.json/route.ts` (an empty file when the
  site isn't a demo, since a static export can't leave a route out). It holds `content/` and the installed blocks'
  record, and lists media, which the demo reads from the site's own address. No host API is called, so the repository
  can be private.
- **Saving:** `Admin` wraps the store in `demoStore()` (`createDemoStore()` in `demo.ts`): reads come from the build's
  copy (or, in `goodfellow dev` and `next dev`, the local backend), and saves go to the browser's IndexedDB. It refuses
  saves from a tab that loaded an older version with `ConflictError`, as a real backend does, so the admin panel's usual
  flows all work.
- **Screens** check `useAdmin().demo`: the banner offers Start over, which reloads the admin panel so every screen
  starts again; Publish's "Published." becomes "Saved in this browser."; the Blocks screen can't add or remove blocks,
  since that changes code.

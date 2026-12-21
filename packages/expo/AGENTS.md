# Native Apps (`@goodfellow-cms/expo`)

Package guidance for `@goodfellow-cms/expo` and native block versions (`/native`). See [AGENTS.md](../../AGENTS.md) for
repo-wide rules. Biome enforces `noReactNativeRawText` in `packages/expo/src/**/*.tsx` and `**/*.native.tsx` (skipping
`SiteText` and `Link`).

## Apps

- **What it is:** `@goodfellow-cms/expo` (`packages/expo`) shows a site natively in an Expo app from its content API,
  with no server. `syncSite()` (`sync.ts`, no React Native, so it's tested in Node) reads the manifest, keeping the copy
  it has where the manifest names a file `isContentName()` refuses (anything but plain paths within the copy, never
  `manifest.json` or `media` or in folders of those names, in any case) or files a case-insensitive phone can't keep
  side by side (`About.json` and `about.json`, or `a` and `a/b.json`). `fileStorage()` refuses what `isKeptName()` does
  and checks each file's address stays in its folder. Sync removes old files before writing new ones, so a file renamed
  by case alone isn't removed once written. It downloads the files whose hash changed into a `ContentStorage`
  (`fileStorage()` from `@goodfellow-cms/expo/file-system`, expo-file-system's documents; `memoryStorage()`), removes
  what the site no longer has, and keeps the pictures kept files show (`mediaAddresses()`, images only, since videos and
  sound would fill the phone), downloading one again when the manifest's `media` hash for it changes (once the kept
  manifest has hashes too). It keeps its old copy offline, where the site has no API (`no-api`), and where
  `readsContent()` says the site's content versions are newer than the app's core reads (`newer-content`). Hermes has no
  Web Crypto, so sync trusts the manifest's hashes, comparing them with the kept manifest's. `keep` chooses the pages
  kept ahead; `loadPage()` downloads the rest when they're opened.
- **Rendering:** `<GoodfellowSite>` (`site.tsx`) keeps the copy up to date on start and on `AppState` `active`;
  `<GoodfellowPage>` (`page.tsx`) draws a page with its header and footer and its photo credits; `<GoodfellowApp>`
  (`app.tsx`) is both with a history and Android's back button. Blocks read `useNativeSite()` (`NativeSite`: settings,
  menus, `nativeCollections()` with each item's rich text, the page's item, view, and `languages` from the page file,
  `richText(block, prop)`, `open()`, `media()`, anchors, language, and color scheme). Site links (`isPageAddress()`)
  open in the app, others with `Linking` (only `https?:`, `mailto:`, `tel:` and `webcal:`; a redirect elsewhere only
  `https?:`), with the manifest's base taken only where it's a path (`basePath()`); old addresses follow the manifest's
  redirects (`redirectFor()`, which takes `//other.example` for another site's, `isSitePath()`, which `findPage()` uses
  too, so deep links to them open the page). The kit (`kit.tsx`, `web.tsx`) is what native blocks are made of:
  `SiteText`, `NativeLink`, `NativeImage`, `RichText` (the content API's `RichTextBlock`s, never HTML),
  `Blocks`/`useBlocks()` (a slot's blocks by the app's blocks, `MissingBlock` for others, or the app's `fallback`),
  `Columns` (by `BREAKPOINTS`), `Disclosure`, `SiteButton`, `OnColor` (text colors on a colored band, since React Native
  doesn't inherit them), blocks' Style (`classStyle()` in `classes.ts`: their `className` read with twrnc while the app
  runs, since content brings classes no build has seen, with the site's theme, breakpoints' (`max-` ones too, so blocks
  hidden on phones are hidden in apps on them) and `dark:` classes picked by `appliedClasses()` (`applied-classes.ts`,
  with no React Native, so it's tested in Node), and twrnc's warnings about the rest kept quiet; `useBlocks()` draws
  each block in a box with its `view` styles and gives `SiteText` in it the `text` ones, which blocks in its slots
  inherit, unless the block is marked `stylesItself()` and applies `useBlockStyle()` itself, as Button does),
  `MediaPlayer` (the phone's player in a WebView with scripts off, from the site's address) and `WebFrame` (another
  site's `https:` page only, links elsewhere opening in the browser only after a tap on the frame, counted from its end
  and used up by the page it opens, and on iOS only where a link was tapped too (`wasTapped()`; `web.test.tsx` draws it
  through react-native-web, the package's `vitest.config.ts` aliasing `react-native`, with `test/webview.tsx` standing
  in for the WebView), and frames within it only over `https:` or as what a page makes for itself (`about:blank`,
  `about:srcdoc`, `blob:`, and `data:`), never another app's address, `frameRequest()`). `nativeTheme()` (`theme.ts`)
  gives the site's colors, light or dark as the site's dark mode allows.
- **Native blocks:** every built-in block has a `.native.tsx` beside its web file in `@goodfellow-cms/blocks`, exported
  as `nativeBlocks` from `@goodfellow-cms/blocks/native` (`src/native.ts`, an entry of its own), with
  `@goodfellow-cms/expo` and React Native optional peers. They import the web files' prop types only, and share what
  they show through modules with no React (`listing-data.ts`, `calendar-data.ts`, `video-data.ts`, `form-data.ts`,
  `docs-data.ts`, `links.ts`, `code-data.ts`, which reads Shiki's colors from the Code block's HTML, and core's
  `tableCells()`), so a native block never brings Puck or the web renderer into an app; keep logic there, not in either
  file. The content API fills in blocks' `defaultProps`, so native blocks get every prop. `native.test.tsx` draws the
  starter's pages from its content API through react-native-web (the package's `vitest.config.ts` aliases
  `react-native`, and `test/webview.tsx` stands in for the WebView), and checks every block in `blocks` has a native
  version.
- **Blocks for apps from shadcn:** `goodfellow blocks add --native <app>` (and `goodfellow-next`) runs
  shadcn-tamagui-codemod (`npxCodemod`, at `CODEMOD_VERSION`; a `CodemodRunner` in tests, which never run it) on copies
  of the item's own code in the app's `goodfellow-blocks/<name>/` and of the site's `@/` modules it uses that the app
  lacks, writes `block.tsx` with `componentNativeBlockSource()` and the app's index with `nativeBlocksIndex()`, and
  turns the codemod's report into `native` notes. It writes into the app's folder, never the site's, since the converted
  code imports Tamagui, which sites don't have.

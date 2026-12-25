# Next.js and Full-Stack Sites

Detailed reference for `@goodfellow-cms/next` static and full-stack Next.js sites. Read
[packages/next/AGENTS.md](../packages/next/AGENTS.md) first for package invariants.

## Next.js

- **Server Components:** Next.js renders Goodfellow pages as Server Components, which have no React context.
  `@goodfellow-cms/react` has a second entry for them (`index.server.ts`, the `react-server` export condition) whose
  `SiteProvider` and `useSite()` keep the site in React's per-request `cache()` instead, and whose `PageBody` uses
  Puck's server `Render`. Export the same names from both entries; a test checks they match.
- **Per-page site data:** Next.js renders the "not found" page in the same request as every other page, so a single
  per-request value is ambiguous. The server entry's Puck config wraps each block's `render` to `setSite()` its own
  page's site first; a block and the components it renders run in one pass. Never rely on `SiteProvider` alone on the
  server.
- **Layout:** the Next.js starter shows the header and footer in `app/(site)/layout.tsx` (`goodfellowPages().Layout`,
  with `PageHeader`, `PageFooter`, and `prepareLayout()`), so they stay mounted between pages, and pages render only
  `PageContent`. `withGoodfellow()` turns off React's debug channel in `next dev` (`experimental.reactDebugChannel`),
  which made the browser's memory grow to gigabytes with the header and footer in a layout; check memory in `next dev`
  (Chrome's task manager) before turning it back on. A layout doesn't know the current page, so its blocks get an empty
  `path`; Menu marks current links with `data-current` and `aria-current`, which `CurrentMenuLinks` sets in the browser
  after each navigation, closing any menu button's links (`details[open]`) too. Blocks in the header and footer must not
  need `path` for anything else. "Page not found" is shown outside the `(site)` layout, so `NotFound` renders the header
  and footer itself.
- **Client Components** in blocks get the site through the browser entry's context: the server `SiteProvider` also
  renders the `"use client"` `SiteProvider` from `site-context.tsx`, so the site, including `components` (which must be
  client references, as `NextLink` and `NextImage` in `packages/next/src/components.tsx` are), is passed to the browser,
  with every page, without members-only collections or the page's item where it's one of theirs (`browserSite()` in
  `browser-site.ts`), which blocks rendered on the server still see. Keep context and other browser-only code out of
  modules the server entry imports, or Next.js refuses to build. `site-context.tsx` is its own build entry so its
  directive survives bundling. `@goodfellow-cms/react` is built one file per module (`unbundle`), like core, so a Client
  Component that imports `SiteLink` from it gets only that: Next.js sends a page every Client Component its layout and
  blocks could use, and one bundled file would bring Puck and the page renderer to every visitor. A test checks the
  Next.js starter's pages load no Puck and stay under 250 kB of JavaScript.
- **Same HTML:** pages must render the same HTML in Next.js as with `goodfellow build`, apart from what `next/link` and
  `next/image` add. A test in `packages/next` compares the Next.js starter's export with the starter's build, so
  `templates/next` keeps the starter's `content/` and `public/` exactly. Shared preparation (entries, `resolveData`,
  base paths in rich text) lives in `preparePage()`.
- **Puck's server `Render`** puts `puck.metadata` in a block's props before looking for slots in them, so metadata keys
  that match a slot's name (an entry's `content`, a Section's `content`) break it. `hiddenFromSlots()` works around
  this; remove it once Puck fixes it.
- **Development:** `withGoodfellow()` runs the local backend on a random port on 127.0.0.1 in `next dev`, and Next.js
  rewrites `/__goodfellow/api/*` to it. It also serves the editor's frames there (`DEV_EDITOR_PREFIX`,
  `startDevEditor()` in `dev-editor.ts`), since Next.js refuses its development files to sandboxed frames: the site's
  config and the editor bundled as one classic script with Rolldown (a dependency loaded only in `next dev`), rebuilt as
  the code changes, with `version.json` counting rebuilds once they settle, which `GoodfellowAdmin` polls to reload the
  frames (`reloadFrames()`). The API trusts any page on this computer (`isLocalOrigin`) since requests arrive through
  Next.js's address. Both development servers refuse requests to any other name than this computer's
  (`isAllowedDevHost()`: `localhost`, IP addresses, and Vite's `server.allowedHosts`), which `handleDevApi()` checks
  itself (`DevApiOptions.allowedHosts`) and `goodfellow dev` checks before the middlewares that run ahead of Vite's own
  check, since a website can point its name at this computer (DNS rebinding) and its pages are then same-origin. Next.js
  passes every header on as the client sent it, so the next dev backend can't tell another computer's requests from this
  one's: it turns itself off, answering 403, while `next dev` answers on this computer's network addresses
  (`answersNetwork()` through `exposureCheck()`, refusing a request that names more than `MAX_FORWARDED_PORTS` ports, on
  each port it may answer on, `exposureChecker()`: `nextDevPorts()` from its arguments and `PORT`, read on every
  request, since Next.js sets it once it's listening, and `forwardedPorts()`, every port a request names, which only add
  ports to check, asked at its first request and again whenever this computer's network addresses change, until it
  does), which the starters' `next dev -H 127.0.0.1` never does.
- **Base path:** `withGoodfellow()` takes `basePath`, or `GOODFELLOW_BASE`, and passes it to pages and the admin panel
  as `GOODFELLOW_BASE_PATH`. `goodfellow build` rewrites finished HTML instead (`applyBasePath`), so it leaves
  `useSite().base` unset; Next.js can't rewrite its output, so pages get `base` and blocks add it through `SiteLink`,
  `SiteImage`, and `withBase`. `next/link` adds the base path itself; `next/image` doesn't, so `SiteImage` passes it the
  full address.
- **Images:** `readMediaSizes()` (cached by modification time) gives `next/image` each image's size, and the Video block
  each uploaded video's. Without a custom loader, `withGoodfellow()` sets `images.unoptimized`, since a static export
  can't optimize images, and lists the smaller copies `goodfellow-next finish` writes (see Media's Smaller copies).
- **Routes:** the page route leaves `dynamicParams` on, so `next dev` shows pages created in the admin panel at once;
  the export only contains `generateStaticParams`' pages.

## Full-stack Next.js sites

- **What it is:** a Next.js app with a server of its own can be a Goodfellow site whose admin panel signs in with the
  app's own sign-in and publishes through the app's server, which reaches the repository with one token of its own
  (`GOODFELLOW_GIT_TOKEN`). It's for developers who choose it; nothing else may depend on it.
  `docs/content/collections/docs/full-stack-nextjs.md` says how to set one up, and strongly recommends keeping the
  content in a repository of its own (see Content in a repository of its own), so the server's token can't change the
  code it runs.
- **Server access:** `GitHost.server({ token })` (`ServerGit` in core's `git.ts`), which both backends implement, gives
  `revision()` and `at(revision, author)`: a `GitBackend` whose reads see the revision the browser loaded (the backends'
  `revision` option) and whose commits name the editor (`author`: GitHub's data API, as with the sign-in worker's
  tokens; GitLab's `author_name` and `author_email`). The fakes record who commits name (`fake.commitAuthors`).
- **The API:** `appApi()` in `@goodfellow-cms/core/server` (`server-app-api.ts`, Web `Request` and `Response` only, so
  it runs on Cloudflare Workers too; `core/node`'s `appApi()` is the same with `nodeProvenance()`) answers `session`,
  reads (`file`, `files`, `version`, `history`), `write`, `changed`, `deploy`, and `ai/<service>/…`, keeping a backend
  for each of the last few revisions read. `goodfellowApi()` in `@goodfellow-cms/next/server` mounts it as a catch-all
  route, making it on the first request so builds need no token. `withGoodfellow(config, { server: true })` builds for a
  server instead of `output: "export"`, including `content/` and `public/media/` with it. Everything visitors get stays
  static, unless the site renders pages from its repository (below): pages are rendered by `next build`, and after it
  `goodfellow-next finish --server` writes the calendar files into `public/calendars/` (`writeCalendarFiles()`) and
  indexes the site's pages into `public/pagefind/` with `writePagesSearchIndex()`, since public files written then are
  still served: `renderedPages()` from `@goodfellow-cms/next/export` renders every one of `sitePages()` from the content
  and the config in Node with `createPageRenderer()`, as `goodfellow build` does, each in its language, so it needs
  nothing `next build` writes and runs before a build that writes no `.next/`, such as vinext's, as well as after one
  (`builtPages()` still reads what Next.js rendered). Where `.next/` isn't there, `exportTrailingSlash()` and the base
  path come from `next.config.ts` itself (`siteServing()`), which `withGoodfellow()` marks with `SITE_SERVING` without
  being called.
- **Pages from the repository:** `goodfellowPages(config, { source })` renders pages from a `ContentSource` as they're
  visited (`loadSourceSite()`, once a request, read as builds read it with `builtSource()` and `shownContent()`, or
  `root`'s files where `source` gives nothing, as in `next dev`), such as `repositorySource(git)` (core's
  `repository-source.ts`: the live branch's newest revision, asked for each time, each revision's content read once with
  `prefetchedSource()`, the last few kept), so with `goodfellowApi({ onPublish })` calling `revalidatePath()` a publish
  shows without a rebuild; `loadSite` on what it returns is the same site, and `language()` is its language for the root
  layout's `<html lang>`, or the built files' where `source` can't be read, since the root layout wraps the admin panel
  and sign-in, which must open then. The page route says `dynamic = "force-static"`, so the host keeps each page once it
  has rendered, and `revalidate` (an hour in the company example, and its sitemap's), since only `onPublish` marks pages
  changed: schedules, `changesOn()` dates, and changes that reach the repository another way show once a page is that
  old. The company example keeps them in Workers KV (`kvDataAdapter()`), since nothing emulates Workers Cache outside
  Cloudflare, so its end-to-end test can count the GitHub requests a visit makes (`/__requests`).
- **Who may do what:** the app's `authorize(request)` gives an `AppEditor` (`login`, `name`, `email`, `role`), `null`
  for nobody or `false` for someone who may not edit, on every request. Owners may change everything but plugins and the
  site's code (installed blocks, `components/`, `lib/`, and `hooks/`, which the server runs), which they submit for
  review (see Plugins; the Blocks screen's **Submit for review**, from `AppSession.codeReview` and
  `Account.codeReview`), unless `codeChanges: "publish"` (`AppApiOptions.codeChanges`, `goodfellowApi({ codeChanges })`)
  lets them publish code; editors may not change what `isSettingsPath()` covers (Site Settings, redirects, updates,
  custom CSS and code, collections' `_collection.json`, installed blocks' code), in any spelling a repository checked
  out on Windows or macOS reads as theirs (`pathKey()`: letter case, letters such as `ſ` that fold to them,
  compatibility forms, and trailing dots and spaces), such as `content/CODE/head.html`, nor a page's or another
  content file's path in another spelling (`isOtherSpelling()`), which the checks below would miss. Editors also may
  not change
  blocks' settings marked `metadata: { owners: true }` (`isOwnersOnlyField()`, such as Custom HTML's `sanitize`):
  `goodfellowApi()` passes `ownersOnlyFields(config.blocks)` as `AppApiOptions.ownersOnly`, and `ownersOnlyChanges()`
  refuses a write where such a value changed on a block, by id, as pages draw it (its starting value where it's left
  out, since `preparePage()` fills defaults in, and `null` a value of its own), a new block's isn't its default, or a
  block with no id that has one set otherwise and wasn't in the file before (Custom HTML uses its HTML as written only
  where `sanitize` is `false`); the editor's frame shows them read-only (`withOwnersOnlyLocked()`,
  `EditorOpen.ownersOnlyLocked`). An owners-only setting that isn't its starting value makes the block the owners' whole
  (any other change to it is refused), two blocks with one id count as a change (`checkPuckData()` refuses them too),
  and pages sent as bytes are read as text (`toFileChange()`). The server checks every write, and `review` the same way
  for settings and owners-only settings; the admin panel only hides what editors can't do (`useCanChangeSettings()`).
- **Never trusting the browser:** every request needs `APP_API_HEADER` and must be same-origin (`Sec-Fetch-Site`, or
  else `Origin`), apart from plugins' `plugins/<id>/…`, which reach their server modules from anywhere, as webhooks
  need, with `editor: null` unless they pass that check (see Plugins). Media is checked as `safeMediaChanges()` would
  (`unsafeMediaChanges()` in `@goodfellow-cms/core/server`'s `svg-check.ts`: a kind `mediaKind()` allows, and SVGs
  already clean by `isCleanSvg()`, which reads them with htmlparser2 by the same rules as `cleanSvg()`, refusing first,
  from its tokens, any nested deeper than `MAX_SVG_DEPTH`, which its parser reads slowly, `svg-rules.ts` in core, and
  refuses what the two parsers could read differently, and what a browser could read in another encoding than UTF-8:
  bytes that aren't UTF-8, an XML declaration naming another encoding, or escape bytes), and someone who isn't an owner
  may change only `content/media-storage.json`'s files, never its plugin or address (`keepsStorageSettings()`). Paths
  must be `isEditablePath()`, and revisions look like commits. Errors from the git host stay on the server
  (`onError`), and answers say only what kind of failure it was. After each `write`, `AppApiOptions.onPublish`
  (`goodfellowApi({ onPublish })`) is given a `PublishedChanges` (the paths, the `AppEditor` and the new revision)
  before the answer, and its failures go to `onError`, never the editor, since the publish has happened. The token is
  never sent to a browser, logged, or put in an answer.
- **Pages for members:** pages' and templates' `visibility` root prop ("Who can see this page", `VISIBILITY_PROP`,
  `everyone` or `members`) and `_collection.json`'s `visibility` mark what only a server can keep to members; core's
  `content/visibility.ts` (`isMembersOnly()`, `isMembersCollection()`, which counts a template marked so too,
  `membersPages()`, `withoutMembersContent()`) says which. The editor offers the setting only where `Account.members`
  (full-stack sites) is set (`EditorOpen.members`, else `withoutVisibility()`) or the page already says `members`
  (`isMembersPageData()`), and the collection settings only there or where it's published (by the collection or its
  template, which unchecking it clears too), with or without items' pages, since items without pages are still left out
  of the content API. Like a collection's, a page's is owners' (`metadata: { owners: true }`, locked for editors by
  `withOwnersOnlyLocked()`, which covers the root's fields, and refused by `appApi()` with `visibilityChanges()`, which
  reads pages sent as bytes too, and counts deleting a members' page, since its address could then be published again
  for everyone). What builds publish beside pages leaves them out: `PageContent`'s `data-pagefind-body`,
  `feedCollections()`, `calendarCollections()` (the calendar blocks offer no files for members' calendars), and
  `prepareContentApi()` (`withoutMembersContent()`). Enforcement is the app's; `goodfellow build`'s and
  `goodfellow-next finish`'s notes warn about members' pages on static sites (`buildNotes()`' `membersPages`,
  `exportedMembersPages()`). `goodfellowPages(config, { paywall })` names a block of the site's own that ends a
  members-only page's teaser: `Page` shows everyone else `teaserData()` (the top-level blocks before the first block
  holding a paywall, then the paywall; only a paywall where there's none, so nothing an editor didn't choose is shown;
  drop zones go with their blocks), `MembersPage` shows every page through `withoutPaywall()`, for the route the app's
  proxy sends members to and must refuse to everyone else, and `shownPage()` picks one, after `expandSyncedBlocks()`,
  since a paywall can be in a synced block.
- **In the browser:** `<Admin server>` (`<GoodfellowAdmin server>`) uses `AppSignInGate` (`app-sign-in.tsx`) and
  `appServer()` (`app-server.ts`), whose backend has no `pages`, `editors`, `updates`, or `drafts`, so those screens
  aren't shown. `next dev` still uses the local backend.
- **AI keys:** `aiServer(keys)` in `@goodfellow-cms/ai` (`server.ts`) sends on only the requests the assistant makes
  (Claude's `v1/messages`, others' `chat/completions` and `models`), each body rebuilt with only the fields the
  assistant sends (`claudeBody()`: one of `CLAUDE_MODELS`, and of `ServerKey.models` where it's given, at most
  `MAX_TOKENS`, text messages and a JSON schema; `chatBody()`: a model, from `ServerKey.models` where it's given, text
  messages and JSON answers), with only the headers they need (of `anthropic-beta`, only `ANTHROPIC_BETAS`) and the
  site's key, and redacts the key from errors; answers go back only as JSON, event streams, or plain text, with
  `nosniff` (`answerHeaders()`), since they're on the site's own address. The admin panel gets the services from the
  session, and `ProviderSettings.server` sends requests there with no key.
- **Tests:** `next-server.spec.ts` runs a full-stack copy of the Next.js starter (`e2e/.site-next-server`) with
  `next start`, its own made-up sign-in, and fakes of GitHub and an AI service served over HTTP by
  `start-next-server-site.mjs`, which only its server calls.

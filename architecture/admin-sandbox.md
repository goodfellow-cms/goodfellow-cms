# The Editor's Sandbox and Admin Addresses

Detailed reference for the two-realm editor sandbox and separate admin addresses. Read
[packages/admin/AGENTS.md](../packages/admin/AGENTS.md) first for package invariants.

## The editor's sandbox

- **Two realms:** the admin panel's page (`/admin`) signs in, keeps tokens and AI keys, and publishes. Puck, the site's
  config, and every block run only in frames sandboxed without `allow-same-origin` (`frame/` in `@goodfellow-cms/admin`,
  started by `mountEditorFrame()` from `@goodfellow-cms/admin/editor`), so their code can't reach the page, its storage,
  or its tokens. Every frame is sandboxed with `allow-scripts` alone (`FRAME_SANDBOX`), development servers' too: a
  sandboxed page's origin is `null`, and both Vite and Next.js rightly refuse their development modules to `null`
  origins, so the development servers serve the frames a bundle instead (see Pages). Never give a frame
  `allow-same-origin`, and never let a server answer `null` origins' reads, which any website's sandboxed frames send.
- **What the page knows:** `AdminSite` (core's `admin-site.ts`, made by `adminSite()` in `@goodfellow-cms/react`): the
  blocks' fields as JSON (`describeSite()`, read with `describedConfig()`), `demo`, `ai`, `registries`, and the git host
  as `GitHost.source` (`hostSource()`: package, export, and JSON options), which the admin entry makes again
  (`goodfellow build` imports the package it names; `GoodfellowAdmin` loads the two Goodfellow hosts it knows, `HOSTS`
  in `@goodfellow-cms/next`'s `admin.tsx`). Never pass the config to the admin page. A Next.js site's
  `app/admin/page.tsx` from before the frames passes `GoodfellowAdmin` its `config`; it then shows `OutdatedAdminPage`
  (from `@goodfellow-cms/admin`), which says how to update it and never signs in, and `goodfellow-next update` replaces
  it where it's still the starter's (`NEXT_SITE_FILES`, see Backends' Updates).
- **Talking:** a frame posts `READY_MESSAGE` to its parent, which answers with a `MessagePort` (`CONNECT_MESSAGE`);
  after that they speak only through `createChannel()` (`frame/channel.ts`) in `frame/protocol.ts`'s terms: `init`,
  `site`, `theme`, `editor.*`, `render.show`, `code.*`, and `media.remember` for the frame, and only `navigate`,
  `media.choose`, and `media.bytes` for the page, which checks everything a frame sends as the site's code may have
  written it. A frame that starts again more than `MAX_CONNECTIONS` times is given up on. Only the page's own frame,
  whose origin is `null` (`fromSandboxedFrame()`), with the key the page put in its address after `#` (`newFrameKey()`,
  `keyedFrameUrl()`), which it sends back with `READY_MESSAGE` (`readyMessage()`, `isReadyMessage()`), connects: a
  sandboxed frame that has gone to another site's page is `null` too, but never has the key. Plugins' admin frames are
  sandboxed the same way, with protocols of their own (see Plugins).
- **Frames:** the editor (`PuckEditor` in the page draws the header, Undo, Redo, the sidebars' buttons, preview widths,
  the AI panel, and Publish; `FrameEditor` in the frame is Puck with its own header hidden, which `Bridge` reports as
  `editor.state`); render frames for previews (`PreviewFrame`, `FrameRender`); and one hidden frame for the site's code
  (`SiteCodeFrame`, `frameSiteCode()`: the pages blocks add and pages rendered for the checks, `SiteCodeService` in
  `site-code.ts`, which `localSiteCode()` answers and tests use directly). In the frames, `FrameProviders` gives the
  admin panel's shared components a stand-in `AdminContext` that can't publish or read, and media choosing goes to the
  page (`MediaChoiceContext`).
- **The canvas:** Puck draws blocks into the frame's own page (`iframe: { enabled: false }`), inside `.gf-canvas`, so
  the site's CSS, theme, custom CSS, and `@tailwindcss/browser`'s output are kept to it with `scopeCss()`
  (`frame/scope-css.ts`: each rule's selectors become `.gf-canvas :is(…)`, the page's own (`:root`, `html`, `body`) the
  canvas, and width media queries container queries), and the page's preview widths resize the canvas
  (`editor.viewport`).
- **Bundles at once:** `goodfellow build` makes the site's bundle, the islands', the editor's, and plugins' frames' (one
  plugin at a time) side by side, each with Vite plugins of its own. Only the site's empties the output folder, so the
  others get `writeAfter()`, which holds their files back until it's done and has them write nothing where it fails. No
  bundle is kept between builds: a cache of code would let whatever else can write to it, such as a plugin's task,
  change the admin panel that later builds publish.
- **Pages:** `goodfellow build` bundles the frames as one classic script (`EDITOR_ENTRY`, IIFE, `EDITOR_PRELUDE` first,
  which removes WebRTC) and writes `admin/editor/index.html` with `editorPolicy()` as its Content Security Policy;
  `goodfellow dev` bundles them the same way, rebuilt as the site's code changes (`buildEditor()` in `editor-bundle.ts`,
  with `watch`), into `node_modules/.goodfellow/editor/`, serves them from there, and reloads the frames, never the
  admin page, once rebuilds settle (`EDITOR_REBUILT_EVENT`, `reloadFrames()`). The frames' page is `editorPage()` from
  core, with `editorPolicy()`, wherever it's written. Next.js sites have `app/admin/editor/page.tsx` (`GoodfellowEditor`
  from `@goodfellow-cms/next/editor`), whose exported page `goodfellow-next finish` gives the policy, with Next.js's
  inline scripts' hashes, and the prelude (`writeEditorPolicy()`); full-stack sites don't, since their frames are static
  files (`goodfellow-next finish --server`) and the page would make their server bundle Puck and every block again, so
  `goodfellow-next update` adds it only where `app/admin/page.tsx` is one the starter wrote (`nextSiteFiles()`).
  Full-stack sites' frames are bundled instead, as `next dev`'s are (`editorFramesOptions()` in `editor-frames.ts`,
  which both share), by `goodfellow-next finish --server` into `public/admin/editor/frames/` (`writeEditorFrames()`,
  `EDITOR_FRAMES_PATH`, which `GoodfellowAdmin` frames where it has `server`), since a server's pages can't be changed
  once Next.js has rendered them and a build such as vinext's writes no `.next/` to change; their page runs no inline
  scripts, so `withGoodfellow({ server: true })` sends `editorPolicy()` as a header there too (`editorFramesHeaders()`),
  with nothing to hash. The policy runs only the site's own scripts and lets frames fetch nothing; a sandboxed page can
  still leave for another address, so it limits what blocks can send without sealing it. Tokens are what the sandbox
  keeps from them. The admin panel's own page has `ADMIN_POLICY` (`frame-src 'self'`, in `adminHtml()`'s meta tag, and
  rendered by `GoodfellowAdmin`, which React puts in the head), so its frames can only show its own address's pages, the
  editor's.

## Admin addresses

- **What it is:** the config's `admin` (`AdminAddress` in core's `admin-domain.ts`: `url`, and `checked`) gives the
  admin panel an origin of its own, such as `https://admin.example.org`, so the site's pages can't reach its storage.
  `adminOrigin()` takes `https://` addresses, and `http://` only for `localhost` and `127.0.0.1`, for tests. It's in the
  config, not content, since sign-in gives tokens to it; `adminSite()` and `describeSite()` carry it to the admin page
  and `goodfellow-site.json`.
- **Two publishes:** with `url` alone, builds guard every page and the sign-in worker gives tokens there too, but the
  admin panel still works at the Site address. The admin panel then checks the address from the address itself
  (`AdminAddressState` in `admin-address.tsx`: a site page there starts with the guard, and is sandboxed or sent away
  where the host sends headers), the only place that can read its pages, and publishes `checked: true`, after which the
  admin page's guard sends it there from anywhere else.
- **Guards:** `goodfellow build` and `goodfellow-next finish` (`guardExport()`) end with `guardBuiltSite()`
  (`node-admin-domain.ts`), which puts `siteGuard()` first in every file a browser opens as a page (`pageFileKind()`:
  HTML, SVG, and XML, `404.html`, redirect pages, and media included; `adminGuard()` in `admin/`, nothing in the
  editor's frames' or plugins' pages, whose `EDITOR_PRELUDE` refuses to run outside a sandboxed frame), checks each with
  `startsWithGuard()`, which refuses anything that could run first (a script, an `on…` attribute, a frame, an XML
  stylesheet, a comment browsers end sooner than it seems to, `<!-->`, `<!--->` or `--!>`), and fails the build, naming
  them, if any can't. Every other file whose name a host may have no type for (`typedByContent()`: any but
  `TYPED_BY_NAME`'s) that starts as a page does (`startsAsMarkup()`, a `<` past a byte order mark and whitespace,
  whatever follows it, since XML's names may start with `_` or a letter outside ASCII, or whitespace to the end of its
  first 1,024 bytes, read in UTF-16 or UTF-32 where a byte order mark or zero bytes say so, as browsers read XML) fails
  it too, since GitLab Pages types such a file by its first bytes; `safeMediaChanges()` and `unsafeMediaChanges()`
  refuse such uploads (`UploadError` `markup`), and the broker asks before them (`media-code`). The site's guard writes
  `<plaintext hidden>`, stops the page, and goes to the same page at the Site address; the admin page's refuses to draw
  itself in a frame. Guards hold no `<` or `&`, so XML can hold them in CDATA, and name their script's namespace, since
  a root element with a prefix (`<svg:svg>`) leaves none by default; an empty root element (`<svg …/>`) is opened and
  closed around the guard. `admin-domain.spec.ts` tries every way a script could run before them
  (`e2e/fixtures/admin-domain`) in Chromium, Firefox, and WebKit, which with `preact.spec.ts` are the only specs the
  Firefox and WebKit projects run.
- **Frames' folders:** a bundler writes what a module imports as an address (`./help.html?url`) beside the frame's
  script, with no prelude, so `admin/editor/` and `admin/plugins/<id>/` (`FRAME_FOLDERS`) may hold only their pages and
  `isFrameFileName()`'s kinds (scripts, styles, maps, fonts, pictures but SVGs, text) that don't start as markup:
  `checkFrameFolder()` stops each frame's build otherwise (`buildEditor()`, `buildPluginFrame()`, and
  `goodfellow-next`'s `bundleEditorFrames()` and plugin frames); rebuilds while watching give it the build just written
  (`FrameBuild`), so it first takes out files that build didn't write and that are older than it, and folders left
  empty, which is why a watching `buildPluginFrame()` refuses a folder not named by the plugin's id, such as `public/`,
  and each builder checks one build at a time, and `guardBuiltSite()` checks them the same way. A build its check
  stopped leaves what it refused in place, so the development servers send a frame's folder only what
  `isServedFrameFile()` allows (`sendFrameFile()` in the CLI's `frame-files.ts` and `@goodfellow-cms/next`'s
  `dev-editor.ts`), answering 404 to the rest. Hosts that take headers sandbox both folders as the admin panel frames
  them (`EDITOR_FRAME_HEADERS`, `sandbox allow-scripts`, and the starters' `vercel.ts` and `withGoodfellow()`'s frames'
  rule likewise), so a file there opened on its own has no address of the admin panel's.
- **Every site's headers:** `goodfellow build` and `goodfellow-next finish` (`writeExportHeaders()`) add
  `cloudflareSiteHeaders()` to `_headers` with `writeSiteHeaders()` (after the site's own, once, by
  `SITE_HEADERS_MARK`): `SITE_HEADERS` everywhere, `SVG_MEDIA_HEADERS` (`sandbox`) on the media library's SVGs, never
  PDFs, which Chrome won't show sandboxed, and, without an admin address, `adminPageHeaders()` and the frames' headers
  on the admin panel, each frame's rule taking away the admin panel's, since Cloudflare joins every matching rule's.
  Files named by their content get `CACHED_HEADERS` (a year, `immutable`) in `CACHED_FOLDERS`: Vite's `assets/`,
  Next.js's `_next/static/`, and the self-hosted Google Fonts (`fonts/google/`, written out in `admin-domain.ts`, which
  imports nothing), leaving out `assets/` where a file there has no hash in its name (`cachedFolders()`, as a site's own
  `public/assets/` wouldn't); never `/media/`, whose files keep their names when replaced, uploaded fonts included.
  Vercel gets the same (`vercelSiteHeaders()`, every policy carrying `SITE_HEADERS`' own since a later rule's header
  takes an earlier one's place there, and the admin panel's rules, at `/admin`, `/admin.html`, and under `/admin/`, at
  every host, and `vercelHeaders()` with an admin address's after them, caching only `fonts/google/`, and `assets/` with
  `assets`, which the starters' `vercel.ts` asks for where the site has no `public/assets/`, since Vercel caches
  Next.js's files itself and Next.js warns about rules for `/_next/`) from the starters' `vercel.ts` and
  `withGoodfellow()` (on static exports only where `VERCEL` is set or there's an admin address, since Next.js warns that
  an export can't send headers). Pages' Content Security Policy (in `SITE_HEADERS`) is only `object-src 'none'; base-uri
  'self'`: limiting scripts, styles, or frames would break custom code and embeds. Where `headersHost()` says Netlify
  (`NETLIFY`, which Netlify's builds set, or `GOODFELLOW_HOST`, `HOST_VARIABLE`), `writeSiteHeaders()` writes
  `netlifySiteHeaders()` instead: Netlify reads `_headers` too, but its documentation doesn't say how rules matching one
  path combine and has no `! Header`, so its rules never set a header twice for one path but the Content Security
  Policy, each rule's policy carrying `SITE_HEADERS`' own (the cache rules' too), and the admin panel's headers go on
  its page's exact addresses, never on the frames under it.
- **On this computer:** `goodfellow preview` sends what the build's `_headers` says for each address
  (`readHeaderRules()` and `headersFor()` in the CLI's `host-headers.ts`, a rule's `! Name` taking away what rules
  before it gave, a folder's page taking its address with the slash), leaving out rules for another host, such as an
  admin address's, which this computer doesn't have, so the guards keep it apart there as on hosts that can't match
  hosts; `goodfellow dev` sends `SITE_HEADERS` with the media library's files and the admin panel's page, with
  `ADMIN_PAGE_HEADERS`, and its frames' files with `EDITOR_FRAME_HEADERS` (`sendFrameFile()`). Both sandbox the media
  library's SVGs (`mediaFileHeaders()`, by its folder in any case in the preview, and at any spelling of its address in
  `goodfellow dev`, which reads it decoded once, as Vite does), say `nosniff` (the preview on every file, `goodfellow
  dev` on those it sends these headers with), and serve only files inside their folder once links are followed
  (`staysInside()`, answering 404 rather than passing a link out of the folder on to Vite, which would follow it),
  though the folder itself may be a link, as `goodfellow content link` makes `public/media/`; each frame's files come
  only from its own folder, the editor's or one plugin's. The preview listens on `127.0.0.1` unless `--network`.
- **Host rules:** Cloudflare Pages and Workers get `_headers` rules (`cloudflareAdminHeaders()`, which
  `guardBuiltSite()` appends): `Content-Security-Policy: sandbox` for everything at the admin address, and
  `ADMIN_PAGE_HEADERS` (COOP, `frame-ancestors 'none'`, `Origin-Agent-Cluster`) for the admin panel, with its editor's
  frames and plugins' allowed in it. Vercel gets the same as `headers` matching the host (`vercelAdminHeaders()`), from
  the starters' `vercel.ts`, which reads the config's line itself, and from `withGoodfellow()`; a Vercel site built from
  its content repository reads its `vercel.ts` before the code is cloned, so that one has the rules written out
  (`withVercelHeaders()`), which `planSite()`, `goodfellow admin`, and `goodfellow broker` keep in step with the code's
  config (`syncContentHeaders()`). Full-stack Next.js sites can't have one: `withGoodfellow({ server: true })` and
  `goodfellow-next finish --server` refuse it.
- **Host redirects:** Vercel also sends pages opened at the wrong address where the guards would, before anything loads
  (`vercelAdminRedirects()`, `permanent: false`): a site page at the admin address to the Site address, and, once
  `checked`, the admin panel at the Site address's host to the admin address. Only navigations
  (`Sec-Fetch-Dest: document`), so frames, what pages load, and the address checks stay put, and only from the Site
  address's own host, so copies and previews keep theirs; the Site address is `content/site.json`'s, never a copy's. The
  starters' `vercel.ts` works them out itself (`adminRedirects()`, reading the config's line and `content/site.json`),
  `withGoodfellow()` adds them with `basePath: false`, and a content repository's `vercel.ts` has the address written
  into its `adminRedirects()` call (`withVercelAdminAddress()`, kept in step with the header rules by `planSite()` and
  `syncContentHeaders()`). Cloudflare Pages' `_redirects` can't match hosts, so the docs give zone Redirect Rules to add
  by hand; GitLab Pages and Netlify have only the guards (`guardBuiltSite()` writes no host rules where `headersHost()`
  says Netlify, and `checkAdminAddress()` expects no sandbox header there).
- **The config line:** `withAdminConfig()` writes `  admin: { url: "…", checked: true },` just inside `defineConfig({`,
  and `configAdmin()`, `vercel.ts`, and `withGoodfellow()` read it back; keep the three in step. The Domain screen's
  Admin address section (`AdminAddressSection`) writes it with the owner's sign-in, reading the config with
  `versions.readAt()`, so it's offered only where the host serves a site at more than one address:
  `PagesDomains.severalDomains` (GitLab Pages, which also connects the domain, `secure(domain, { primary: false })`),
  Cloudflare Pages and Workers, Netlify, and Vercel.
- **Content in a repository of its own:** the config is the code's, which content-only sign-ins can't publish, by
  design, since sign-in gives tokens to the address. The Domain screen (`CodeAdminAddress`) connects the domain and
  shows what a developer runs, reading the code's config through `updates.code` where the sign-in can:
  `goodfellow admin add`, `check`, and `remove` (and `goodfellow-next admin`), which are `setAdminAddress()` and
  `checkSiteAdminAddress()` in `@goodfellow-cms/core/node` (`node-admin.ts`). The check is `checkAdminAddress()`, the
  same one the Domain screen runs from the address, read from a computer, which a browser's cross-origin rules don't
  stop; it expects the sandbox header where the site's setup files, the code's or the content repository's, say
  Cloudflare Pages or Workers, or Vercel (`outsideHost()`). `planSite({ content, admin })` writes the address,
  unchecked, into the code's config.

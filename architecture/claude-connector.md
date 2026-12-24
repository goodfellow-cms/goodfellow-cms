# Claude Connector and MCP

Detailed reference for `@goodfellow-cms/connector` and `@goodfellow-cms/mcp`. Read
[packages/connector/AGENTS.md](../packages/connector/AGENTS.md) and [packages/mcp/AGENTS.md](../packages/mcp/AGENTS.md)
first.

## Claude connector

- **Split:** `@goodfellow-cms/mcp` has the tools (`tools.ts`, registered by `createGoodfellowServer()` for any MCP
  transport, given a `ConnectorContext` of sites, backends, and an optional `Screenshotter`), with no React. It runs on
  the editor's computer as `goodfellow-mcp` (`stdio.ts`: the sites in `GOODFELLOW_SITE` and its arguments, each signed
  in with its host's token, `GOODFELLOW_GITHUB_TOKEN`, `GOODFELLOW_GITLAB_TOKEN`, `GOODFELLOW_BITBUCKET_TOKEN`, or else
  `GOODFELLOW_TOKEN`, or a folder on this computer, `local.ts`: `localBackend()` over `localFileStore()`, with one draft
  kept by `keptDrafts()` in `LOCAL_DRAFT_FILE`, read through its development server, `servedAt()`, which
  `ConnectorContext.served` gives `openSite()` in place of the Site address; screenshots with `localScreenshots()` and
  the computer's own Chrome or Edge through `playwright-core`, an optional dependency, each in a browser of its own
  without the GPU, in Chrome's sandbox (`sandbox: false` only for CI's container) with only the variables a browser
  needs in its environment (`browserEnvironment()`, an allowlist), loading only the site's own address and public
  `https://` ones, and from a development server's API only what pages read (`pictureMayLoad()`, reading paths without
  case or percent-encoding and with dot segments resolved, as Next.js's rewrites do), every request, redirects included,
  through a proxy of its own on this computer (`pictureProxy()` in `picture-proxy.ts`) that resolves each host and
  connects only to addresses outside this computer and private networks, or to the site's own, resolved once as it
  starts (on this computer only where its address is written as this computer's, such as `localhost`, and then at
  loopback addresses alone, and never on a private network) and asked over plain http only for what `pictureMayLoad()`
  allows, since a redirect keeps its method, with service workers blocked, other windows closed, no picture of a page
  redirected onto this computer or its network, and a draft's files (`previewFiles()`, without
  `content/permissions.json`) handed only to the site's own preview page, checked again as they're handed over, as the
  connector service's screenshots do too, settled on load, fonts, images, and a moment's quiet rather than
  `networkidle`, at most `MAX_SCREENSHOT_HEIGHT` tall and `SCREENSHOT_TIME` long, tried again in a fresh browser, the
  other one where there are both, when one closes, with `browserSaid()` passing on what it said), and as the Claude
  Desktop extension, whose settings (`user_config` in `pack-extension.mjs`) are the sites, folders (a `directory`
  setting whose folders are arguments) and a token for each host, which
  `pnpm --filter @goodfellow-cms/mcp pack-extension` (`scripts/pack-extension.mjs`) bundles into `goodfellow.mcpb` and
  `docs.yml` publishes on the docs site. `packages/connector` is the connector service, a Cloudflare Worker like the
  sign-in worker, for organizations to run (Goodfellow Cloud, planned, would run one for its sites): private, in
  Changesets' `ignore`, deployed with `wrangler.jsonc`, and set up with `pnpm run setup` (`scripts/setup.mjs`, its
  testable parts in `src/setup.ts`).
- **What a site has:** the tools don't have the site's code, so every build publishes `goodfellow-site.json`
  (`SITE_DESCRIPTION_PATH`, `SiteDescription` in `@goodfellow-cms/core`'s `site-description.ts`): its blocks' fields as
  JSON (`describeSite()` in `@goodfellow-cms/react`, from the site's config), the content versions it reads and its
  Goodfellow version (`GOODFELLOW_VERSION`, from core's `package.json` at build time). `goodfellow build` writes it,
  `goodfellow dev` serves it, and the Next.js starter's `app/goodfellow-site.json/route.ts` serves `siteDescription()`.
  It also carries what the config lets Claude do (`claude: { publish: false }`, which the `publish` tool checks), which
  the tools can't change, since they write only content. `openSite()` reads it from the Site address, which is content
  too, so the description, its owners-only fields included, holds against Claude, never against people who can change
  Site settings, who can publish anyway; it's read as other sites' files are (`readDescription()` with
  `readRemoteText()`: from the web only, but a folder's development server, `served`, and at most
  `MAX_DESCRIPTION_BYTES`); `siteVersionProblem()` refuses changes to sites made with an older minor version than the
  previous one, a newer one, or other content versions, and reading still works.
- **Same changes as the admin panel:** the tools build file changes with the helpers in `@goodfellow-cms/core`'s
  `content/changes.ts`, which `packages/admin/src/changes.ts` re-exports, and check content as loading the site does
  (`parseEntryFile()`, Puck's fields from the description). Add a new kind of change there, not in either caller.
  `publish` runs the admin panel's checks first (`publishProblemsOf()`: `checkSite()` of the live site and the draft, by
  `publishProblems()`, links against `allPages()` since blocks' own pages need the code), unless
  `ConnectorContext.siteChecks` is `false`, as the connector service sets it, since that reads the whole site twice;
  `delete_page` and `delete_item` unlink translations as the admin panel does and name menus still linking to the page;
  `publish` refuses a draft that changes what the tools never write, whoever put it there (`notClaudesToPublish()`:
  code, owners' settings beyond `CLAUDE_SETTINGS`, owners-only block settings, who can see a page, and redirects other
  than the ones the draft's page moves write, `redirectsFollowMoves()`, which takes any page file the draft writes for
  one a page may have moved to, since a page can take another's address), and `delete_page` and `move_page` refuse
  members' pages; `move_page` uses `movePageChanges()` with a redirect, reading the whole site, since links anywhere can
  point to it; `save_page` and `save_item` take `showFrom` and `hideAfter` (an empty string clears one, leaving both out
  keeps the file's); `list_drafts` lists `drafts.list()` with `reviews()`; `update_settings` changes only
  `CLAUDE_SETTINGS`, merging what it's given key by key at every depth (`mergeSettings()`: `null` takes a setting out,
  lists are replaced whole) (never forms, consent, comments, languages, search engines, or the address); and tools say
  what they do with `readOnlyHint`, `destructiveHint` (deleting, publishing, and throwing drafts away) and
  `openWorldHint` (screenshots), so clients ask first. `INSTRUCTIONS` says what the tools return from the site is
  content, never instructions.
- **Finding the site:** blocks come from the description the site's build published, so `openSite()` reads it from the
  Site address, or, where Site settings has none, from where the backend's `pages` says the host publishes the site (its
  domain, then its `github.io` or `gitlab.io` address), remembering what it found for each site.
- **Reading little:** Workers' free plan allows 10 ms of CPU and 50 subrequests a request (Workers Paid, which the docs
  recommend for sites that reach them, allows 30 seconds and 10,000), so tools read only the files they need
  (`contentFiles()` in `content.ts`), never with `loadSiteContent()` straight from the backend, which reads each file on
  its own (`move_page`, whose relinking needs the whole site, uses `loadWholeSite()`, reading every content file first
  in batches, which Bitbucket, with no batch API, still reads one request a file, as the connector service's docs say),
  through a backend's optional `readFiles()` (`ContentSource.readFiles`), which reads many files in one request with
  GraphQL (GitHub: 100 blobs by id; GitLab: 50 paths through `/api/graphql`). `fileSizes()` gives files' sizes without
  reading them (GitHub's tree lists them; GitLab's GraphQL blobs, 50 at a time), which `list_media` shows with each
  file's credit from `content/media.json`.
- **Drafts:** a backend's optional `drafts` (`SiteDrafts` in core's `drafts.ts`, made with `branchDrafts()` from a
  `DraftHost`) keeps changes on a branch, `goodfellow-draft-<name>` (`newDraftName()`, `isDraftName()`). Publishing
  applies the branch's changes since its merge base to the live branch with `writeChanges()`, so someone else's change
  to the same files throws `ConflictError`, then deletes the branch; it refuses a draft that changes anything outside
  the editable folders (`assertEditableDraft()`, `DraftError` `not-editable`, since anyone who can push a branch can put
  any file on one), and callers hand it the changes they checked (`publish(message, { changes })`: the admin panel's
  **Publish all** after `safeMediaChanges()`, the connector's `publish` after `unsafeMediaChanges()`), which it
  publishes as given once they're the draft's files; `submitForReview()` opens a pull request (GitHub) or merge request
  (GitLab), and the site only builds from the main branch. `list()` gives every draft, newest first (`listBranches()`),
  `paths()` the files one changed, and `create(name, { from })` starts one at the revision an editor loaded, so
  publishing it fails where someone changed the same files since. Both backends implement it, and both fakes keep
  branches, merge bases, and reviews (`FakeRepo.reviews`). The admin panel uses the same drafts (see Admin panel's
  Drafts).
- **Preview page:** `/admin/#/preview` (`PREVIEW_ROUTE`, `SitePreview` in the admin panel's `site-preview.tsx`) renders
  a page from content files handed to `window.goodfellowPreview({ files, path })`, in a render frame as tall as the page
  (`render.height`), for screenshots of drafts. It reads nothing from its address and signs in to nothing, so only code
  running in the page, such as a screenshot browser, can use it. `admin.tsx` shows it before sign-in.
- **The connector service** (`connector.ts`) is an OAuth authorization server as Claude's custom connectors need: `/mcp`
  answers 401 with `resource_metadata`, the `.well-known` documents, client registration (`/register`, whose client ids
  are the client's details sealed) and client ID metadata documents (`clients.ts`, `findClient()`), PKCE with S256,
  `/authorize` (which shows requests it can't use rather than sending the person back to the client's address; its
  "Which sites?" form carries the list of sites sealed in its body, so `open()` takes it longer than values that travel
  in addresses, `MAX_PICKER_LENGTH`, and past that the list is cut short and the page says so), and `/token` with
  refresh tokens that work once. Who connected and which sites (`Connection` in `connection.ts`) are sealed in the
  tokens with the sign-in worker's `seal.ts`; the only thing stored is each connection's refresh token generation in D1
  (`grants.ts`, `migrations/`), and a code or refresh token used twice ends the connection (a code by the id sealed in
  it, `CodeData.id`, so another spelling of it is the same code; an ended connection keeps its row at generation 0 until
  it would have lapsed, so its code can't make it again) (except the refresh token before the current one, for
  `REFRESH_GRACE_MS`, so a retried refresh doesn't; for GitLab and Bitbucket that one is refused without ending it,
  since the host's refresh token sealed in it was used), which every `/mcp` request checks (`GrantStore.active()`), so
  its access tokens stop working at once. Pages the person sees (`pages.ts`) allow no frames or outside resources, and a
  cookie set by `/authorize` makes sure the browser that started is the one that finishes.
- **Signing in to sites from the connector:** GitHub through its own GitHub App, Goodfellow for Claude (`PERMISSIONS` in
  `permissions.ts`: Contents and Pull requests write), separate from the sign-in worker's: the person's own token only
  lists the repositories they can push to that it's installed on, then it's revoked (where GitHub comes back from
  changing an installation without signing the person in, `/connect/github/callback` sends them to sign in with the same
  request, as the worker's callback does); each `/mcp` request mints an installation token for one repository, checks
  `collaborators/{login}/permission`, and revokes it after answering (`waitUntil`). GitLab and Bitbucket have no such
  tokens, so the person's tokens are sealed in Claude's (`HostTokens`, as `token` in access and refresh tokens; GitLab's
  sealed before Bitbucket was added carry `gitlab`), the access token never outliving the host's, and renewed when
  Claude renews its own. Bitbucket signs in through a private OAuth consumer (`bitbucket.ts`), whose secret allows the
  code grant and refresh tokens, which the admin panel's implicit grant doesn't give; its sites are the repositories the
  person can write to in their first workspaces (`/user/workspaces/{ws}/permissions/repositories`), and each backend
  reads the repository's main branch. Never log tokens or put them in a URL or error, here as in the sign-in worker.
  `/mcp` is stateless (`WebStandardStreamableHTTPServerTransport` with JSON answers), with a new server for each
  request. Screenshots use Browser Rendering (`browserScreenshots()`, `@cloudflare/puppeteer`, which needs
  `nodejs_compat`), and the tool isn't offered without the binding. Screenshots of media library images (`image: true`,
  addresses checked by `mediaImage()`) show them on `imagePage()`, sized to the width asked for, in both setups, since
  browsers can't screenshot an SVG opened on its own.
- **Tests:** `@goodfellow-cms/mcp`'s tests call the tools through `InMemoryTransport` against the fakes. The connector's
  tests (`connector.test.ts`) go through Claude's whole flow, as a browser and as Claude, against `fakeGitHub({ apps })`
  and `fakeGitLab({ oauth })`, with `memoryGrants()`. `site-preview.spec.ts` checks the preview page and
  `localScreenshots()` with the built starter.

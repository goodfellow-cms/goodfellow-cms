# Sign-In Worker

Detailed reference for `@goodfellow-cms/worker`. Read [packages/worker/AGENTS.md](../packages/worker/AGENTS.md) first
for package invariants.

## Sign-in worker

- **What it is:** `packages/worker` is a Cloudflare Worker, Goodfellow's only server code, for sites' owners to run,
  from their browser or a computer (Goodfellow Cloud, planned, would run one for its sites; see Goodfellow Cloud), which
  signs editors in with GitHub through two GitHub Apps: the everyday app (`EDIT_*`, Contents and Pull requests write;
  Actions, Checks, Commit statuses, Deployments, Metadata, and Pages read) and the owners' app (`OWNER_*`,
  Administration, Actions, Contents, Pages, Secrets, Variables, and Workflows), whose tokens only the Editors, Domain,
  and Updates screens and the setup page use. It's private (not on npm, and in Changesets' `ignore`), uses Web APIs and
  Octokit's `universal-github-app-jwt` for the apps' JWTs, and is deployed with `wrangler.jsonc`;
  `docs/content/collections/docs/sign-in-service.md` says how to run your own.
- **Setting it up from a browser:** owners deploy it with Cloudflare's Deploy to Cloudflare button from
  `goodfellow-cms/goodfellow-sign-in`, a public repository holding `packages/worker/deploy/` (`wrangler.json` with no
  `vars`, since the setup page writes its settings as secrets, which a var of the same name would clash with, and
  `keep_vars`; `deploy.mjs`, which deploys with `--var WORKER_NAME:<its name>` and a random `--var WORKER_ID:<hex>` each
  deploy; an exact Wrangler with its lockfile and the `SITE_OVERRIDES` for what it installs; `update.mjs` and
  `update.yml`) and the worker bundled into one file (`tsdown.bundle.config.ts`, `dist/bundle/worker.js`), which
  create-goodfellow's build carries as `templates/sign-in/`. The deployed worker's `/setup` (`self-setup.ts`, only where
  `WORKER_NAME` is set, and its own address leads there until it's set up, `isConfigured()`) takes a Cloudflare API
  token made from a link that fills in its permissions (`TOKEN_TEMPLATE_URL`), finds itself in that token's accounts (a
  worker of its name whose settings hold its `WORKER_ID`, where it has one; refusing a token that reaches more than 20
  accounts, or such a worker in more than one, stopping at the second), and writes its secrets through Cloudflare's API,
  taking forms only from its own page (`Sec-Fetch-Site`, or else `Origin`): a new `SESSION_KEY` every time, never one
  already there, `ALLOWED_ORIGINS` (always, `parseAddresses()`), then each app's keys and slug as the manifest flow
  gives them, at `/setup/github/callback`. A token reaches only its own account's Workers, so nobody else can set up an
  owner's worker. Between steps the token travels sealed under the new key in a `__Host-` cookie named by the key's
  `keyId()`, so a version still running with the key before waits for the next, for half an hour at most, and is never
  kept, logged, or shown; errors never show what Cloudflare or GitHub answered. Once set up, `/setup` only changes
  `ALLOWED_ORIGINS`, with a token again. Copies update themselves: `update.yml` runs `update.mjs` weekly, which takes
  the highest create-goodfellow release a day old from npm, never one lower than the copy has (`chooseRelease()`,
  recorded as `goodfellowRelease` in its `package.json`), packs it with `--ignore-scripts`, checks before unpacking it
  that its provenance, a signed in-toto statement read from npm's registry only (`attestationsAddress()`), names this
  repository's `release.yml` and the file by the integrity worked out from its bytes (`provenanceProblem()`,
  `fileIntegrity()`), has `npm audit signatures` check that file alone, then copies its `templates/sign-in/` over,
  keeping the Worker's name, and pushes, which Cloudflare deploys; GitHub can't let a workflow change workflow files, so
  `update.yml` itself stays as it was. create-goodfellow's `sign-in-template.test.ts` checks the copy, and
  `self-setup.test.ts` goes through the page against a fake Cloudflare.
- **Setting it up from a computer:** `pnpm run setup` in `packages/worker` (`scripts/setup.mjs`) deploys it to learn its
  address, creates both apps through GitHub's app manifest flow from a page it serves on 127.0.0.1 (`appManifest()` in
  `src/setup.ts`, whose permissions are what `PERMISSIONS` asks for; the page answers only at `127.0.0.1:<port>`,
  sending `localhost` there, and GitHub's way back only with the cookie it set, its own name for each port
  (`setupCookieName()`), which it gives out once, only at the address it opens with its `?key=`, since a website can
  point a name of its own at this computer and read the page, and another program on it could ask first, both scripts
  answering through `setupRefusal()`, which says in the browser and the terminal what to do when GitHub comes back to
  another browser, each problem told in the terminal once (`problemsToTell()`); then it shows each app's address and
  owner, `createdAppSummary()`, and asks until the person answers y or n, saving the keys only for y, since Enter
  pressed by habit would lose keys GitHub gives only once, as the connector's setup does too), writes their slugs and
  `SETUP_ORIGINS` into `wrangler.jsonc` (`withVars()`), sets the secrets with `wrangler secret bulk` through standard
  input, never in arguments or files, keeps an existing `SESSION_KEY` unless it made new apps (`needsNewSessionKey()`,
  so the old apps' sessions end), deploys again, and checks `/health`. Its testable parts are in `src/setup.ts`;
  `GITHUB_WEB` and `GITHUB_API` point it at a fake GitHub.
- **Flow** (`worker.ts`): `/github/check`, then `/github/start` to GitHub, and `/github/callback` back to the admin
  panel with a grant in `goodfellow_sign_in` (or a problem in `goodfellow_sign_in_error`), after the address's `#`, in
  the screen's own query (`#/settings/editors?goodfellow_sign_in=…`), so hosts' logs never see it, where `start` was
  given `fragment=1` (`StateData.fragment`; older admin panels get the query, which `signInReturn()` still reads), which
  `/github/session` exchanges, with the PKCE verifier only that tab has, for a session and the first token (the setup
  page's grant holds GitHub's one-time code, exchanged only then, so its address never carries a way to the person's
  token); `/github/token` renews it about once an hour. Each POST's body is read only until a piece takes it past
  `MAX_BODY`, and none of that piece is kept (`boundedText()` from `@goodfellow-cms/core/server`, which the company
  example's Stripe webhook shares), answering 413 past it; the setup page's forms are read the same way, up to
  `MAX_FORM_BYTES`, answering 400. With `install=1` (`RedirectOptions.install`, offered where the problem is
  `not-installed`), `start` goes to the app's install page instead, which signs the person in too, since the apps
  request authorization during installation; the address can only be checked once it's installed, so the callback checks
  it then, and answers with a page, never a redirect, if it isn't the site's. Bodies are sent as `text/plain` JSON, so
  browsers send no preflight. Installations are remembered for a few minutes, and that the app isn't on a repository for
  a minute (`MISSED_INSTALLATION_MS`), since each lookup is signed as the app and shares the hourly limit every site's
  tokens are made within (at most `MAX_REMEMBERED` repositories, `remember()`, since anyone can ask about any); coming
  back from installing, and the setup page's check of a repository it has just made, ask again, and the addresses
  `/github/check` and `/github/start` compare with for two (`ADDRESS_CHECK_MS`, since anyone can ask for those), while
  giving a token always reads them again; where GitHub refuses a remembered one, as once the app is uninstalled or the
  repository taken out of it, `withInstallation()` looks it up again, so the person is told `not-installed`, never
  `unavailable`. - **Nothing stored:** the person's own GitHub token is revoked in the callback, once it's shown who
  they are and that they may sign in; after that, each `/github/token` checks they still may with the installation token
  (`collaborators/{login}/permission`). Sessions are sealed with AES-GCM (`seal.ts`, under `SESSION_KEY`, each sealed
  value bound to its kind and given an expiry) and hold only who and which site, and when they signed in (`signedInAt`):
  renewing reseals a session only until its lifetime since then (`sealSession()`), so a session in use still ends. The
  one exception is the setup page's session, which keeps the person's token, sealed, until the repository is created
  (then it's revoked); the worker refuses the session after 30 minutes, but storing nothing, it can't revoke the token
  of a setup left unfinished, which stays good at GitHub until GitHub's own expiry, inside a session nobody can open.
  Never return it, log it, or put it in a URL. What the admin panel gets is an installation token for the one repository
  with the purpose's `PERMISSIONS`, lasting an hour, or without `LATER_PERMISSIONS` (Checks, Commit statuses, and Pull
  requests, the setup page's Secrets) where an installation hasn't accepted those yet (`purposeToken()`); tokens the
  worker makes only to check something, or that fail a check, are revoked straight away. Signing out forgets the session
  and revokes the admin panel's installation token.
- **Only to the site's address:** tokens go only to the origin of `content/site.json`'s `url`, read with an installation
  token every time one is given, and its admin address's (`siteAddresses()`, from `goodfellow-site.json` at the Site
  address, fetched without following redirects: one that isn't there or redirects names none, and one that can't be read
  just now gives no tokens, `unavailable`, since a token broker it names keeps them from the site's own pages), or only
  to its token broker's where that names one, never to `isLocalAddress()`, nor to a Site address on a private network
  (`isPrivateAddress()`, whose description isn't asked for), and `start` refuses to redirect anywhere else (it shows a
  page instead). The grant comes back only to the page there that signs in (`SiteAddress.paths`): the admin panel
  (`adminPaths()`) under the address's own path or the origin's root, or the token broker's page, never another page at
  the origin, since an editor's redirect there would pass the grant on; `start` checks it, and the callback once more
  after installing. A link can't make an owner's sign-in remembered (`remember` is only ever for editors'). The setup
  page's address is `SETUP_ORIGINS`. Editors can change the files those addresses come from, so `ALLOWED_ORIGINS`, where
  set, is the only list tokens go to (the site's addresses that are in it), and an owner's `start` to an origin not in
  it first shows `confirmPage()`, naming the origin, and goes on only with the `CONFIRM_COOKIE` that page set
  (`SameSite=Strict`, so a link from elsewhere can't), since GitHub signs in people who approved the app before without
  asking. Every sign-in's sealed state carries the hash of `STATE_COOKIE`, a random value `start` keeps in the browser
  it was sent to, and the callback goes on only in that browser, so a state someone started can't be handed to anyone
  else through GitHub's link. The worker's pages can't be framed (`PAGE_HEADERS`). Tokens made only to check something
  are revoked even when the check fails (`checkSite()`'s `finally`).
- **Why it stores nothing** (the maintainer's decision, so don't add storage without one): owners run their own worker
  on Cloudflare's free plan, and a store (KV, D1, or a Durable Object) would add setup, limits, and costs to every one
  of them, and something to protect and back up; with nothing stored, a worker that's broken into or misconfigured gives
  up no tokens, sessions, or list of editors, since everything it knows comes sealed from the browser or fresh from
  GitHub, which stays the one place that says who may edit (checked on every renewal). What that costs, accepted: a
  session can't be ended before its lifetime from the worker, so signing out ends it only in that browser, and a copy
  taken from it before then works until it ends, except while the person is removed from the repository (within the
  hour, and only until they're added again), and unless `SESSION_KEY` changes (everyone, at once, though installation
  tokens it gave out last until GitHub ends them, within the hour), which the docs say is how to end it; and there's no
  record of which tokens it gave or which confirmations people made, which the host's own records cover (commits name
  the editor). Anything that would need a list it keeps, such as revoking one session or rate limiting, belongs in
  Cloudflare's settings or the host instead.
- **Limits:** every request the worker gets counts towards Cloudflare's daily limit, even one it turns away, so it keeps
  no counts. Cloudflare limits it instead: when the free plan's requests run out, or a rate limiting rule (which needs a
  domain of its own, not `workers.dev`) blocks a computer, the browser can't read Cloudflare's answer, which is
  `unavailable`, and the sign-in screen opens the token form. Requests that can cost one signed as the app
  (`/github/check`, `/github/start`, `/github/token` and `/github/session`, `LIMITED_PATHS`) also go through
  Cloudflare's rate limiter, the `LOOKUPS` binding in both Wrangler configs, 60 a minute for each address (an
  IPv6 one by its first 64 bits, `countedAddress()`), counted under the worker's own host too since an account's workers
  can share a namespace, answering `unavailable` with 429 past it, since the app's hourly limit at GitHub is every
  site's. It slows one address, not many together; the worker keeps no count itself, and runs unlimited without the
  binding. Missing installations are remembered apart from found ones (`missedInstallations`), so asking about many
  repositories never forgets a site's, and a session gives code tokens only for the first code repository it asked about
  (`SessionData.codeRepo`, `codeFor()`).
- **Naming it, and GitLab's and Bitbucket's own:** Site Settings' Security tab (`SignInSection` in
  `sign-in-settings.tsx`) publishes the backend line's `signIn` on GitHub, once the service's `/health` says it's set
  up, and walks owners through GitLab's application or Bitbucket's consumer form, with each value to copy
  (`signInRedirectAddresses()`: the admin panel at the Site address, the admin address, and the token broker), before
  publishing its `clientId`, since neither host lets a site make one for a normal account. Core's `sign-in-config.ts`
  reads and writes the line (`configBackendHost()`, `configBackendOption()`, `withBackendOption()`, which changes the
  `backend:` call's options where they hold no objects, and gives `undefined` otherwise, for a developer to change by
  hand), and `goodfellow sign-in service|client-id|remove` and `goodfellow-next sign-in` (`setSignIn()` in
  `@goodfellow-cms/core/node`'s `node-sign-in.ts`) do the same for content repositories, whose config is the code's.
- **In the browser:** `github({ signIn })`, the address of a worker the site's owner runs (none by default, since each
  owner runs their own; never default to an address the site's owner doesn't run), offers it only off this computer,
  through `SignInService` (`sign-in.ts`); `renewingToken()` is the backend's token (`ApiOptions.token` can be a
  `TokenSource`, retried once on a 401). With an app's token, commits are made with Git's data API (`writeCommit()`),
  naming the editor as author with their `users.noreply.github.com` address, since `createCommitOnBranch` would name the
  app. The owner's sign-in (`OwnerAccess.startRedirect`) comes back to the same screen and is kept in memory only.
  `githubSetup()` creates repositories through `/github/setup/*`. Problems are `SignInError`s (`not-installed` with a
  `link`, `no-address`, `wrong-address`, `local-address`, `not-owner`, `unavailable`), and the sign-in screen opens the
  token form for those that tokens get around. The Domain screen's reminder to add a new address to the host's OAuth
  application shows only where `GitHost.redirectAddressesListed` (GitLab), since the worker follows the Site address.
- **Tests:** `@goodfellow-cms/worker/testing` (`testSignIn()`) makes both apps with keys of their own for
  `fakeGitHub({ apps })`, which fakes app JWTs, OAuth, installing apps, installations, and installation tokens
  (`fake.issued`, `fake.authorize()`, `fake.install()`, `fake.commitAuthors`). The worker's tests drive `github()` and
  `githubSetup()` through it as a browser would; `sign-in-worker.spec.ts` serves the built GitHub site at
  `https://parish.example` and routes the worker's address to the same code.

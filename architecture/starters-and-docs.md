# Starters, Examples, Docs Site, and Sponsors

Detailed reference for `docs/`, `templates/*`, `examples/*`, `create-goodfellow`, and GitHub Sponsors automation. See
[AGENTS.md](../AGENTS.md).

## Starters and examples

- **Documentation site:** `docs/` is a site of its own, built with `goodfellow build`, with blocks of its own
  (`DocsLayout`, the setup page's `SiteSetup`, and `SoftwareDetails`, the home page's schema.org `SoftwareApplication`).
  Before each build and `pnpm dev`, `docs/scripts/llms.mjs` writes what AI tools read (llmstxt.org): each docs page's
  Markdown at its address with `.md` after it, `llms.txt` listing them by section, and `llms-full.txt`, all ignored by
  git, at the domain's root, since the site is at https://goodfellowcms.com. It isn't a template, so `create-goodfellow`
  doesn't copy it. `.github/workflows/docs.yml` publishes it to Cloudflare Pages with each release, built from the
  release's commit, so it describes what's on npm, with the Site address `DOCS_URL` sets, whatever the release's
  `content/site.json` says; it has no admin panel online. Building runs the release's code, so a job of its own with no
  secrets builds it, and a job that runs none of it uploads the files with Cloudflare's token (`wrangler pages deploy`,
  at an exact release installed with `npm ci` from `.github/wrangler/`'s lockfile, which a test checks names every
  package with its integrity hash). The site was at `goodfellow-cms.github.io/goodfellow-cms`, so the same workflow, run
  by hand with `old_address`, publishes two pages to GitHub Pages there, the home page and the `404.html` GitHub Pages
  serves for every other address there, whose script sends people to the same page at the new address. It also builds
  the demo, which it publishes at https://demo.goodfellowcms.com as a Pages project of its own (`DEMO_URL`,
  `DEMO_PAGES_PROJECT`), sending its old addresses, `/demo/` beside the docs, on from there with `_redirects` lines the
  deploy job adds to every version of the docs, each with a query and an anchor of its own, so the old address's aren't
  carried over (`docs/scripts/demo.mjs`: the parish example as the release's create-goodfellow makes it, with the
  recommended blocks and the Gutenberg plugin, in demo mode, from npm, built without a plugin that can't be installed
  yet, with a warning). Its schedule runs hourly, since GitHub starts scheduled runs hours late or not at all, and its
  `check` job builds only when the live site's records are unreadable, name another commit, or have passed their
  `currentUntil`, keeping a commit on `master` newer than the release (a fix published by hand); a scheduled build
  reuses the docs an earlier run on `master` built from the same commit and Sponsors list (the newest
  `docs-site-<commit>-<sponsors>` artifact, handed on by the check job so the build job holds no token, unless its own
  `currentUntil` has passed, when the docs are built again too, as they are, with a warning, where GitHub can't list the
  artifacts or read a run, rather than fail the check) and builds only the demo, with create-goodfellow from npm at that
  commit's version, so the demo's dates stay current; then `docs/scripts/screenshots.mjs` (serving the built files
  through `servedPath()`, and `demo.mjs` running programs through `commandToRun()`, both in
  `docs/scripts/script-helpers.mjs`, which imports nothing but Node's own) takes the docs' screenshots with the runner's
  Chrome (`playwright-core`) into `dist/screenshots/`, never the repository: the setup page, the demo's admin panel, and
  the sign-in screen of the same site stored on GitHub (`GOODFELLOW_SIGN_IN_PREVIEW`, which `demo.mjs` builds for it
  alone), which pages show as `/screenshots/<name>.png`; its home page and the README link to it. The demo and the
  screenshots are built in a `demo` job of their own, since the demo's site installs from npm with no lockfile, and the
  deploy job uploads only its `demo/` folder, to the demo's project (refusing a `_worker.js`, which Pages would run),
  and adds only its `screenshots/*.png` (checked to be pictures) to the docs and the Claude Desktop extension the
  `build` job made, which it takes by the artifact's number and digest, the build job's outputs. A scheduled build
  reuses only docs uploaded before their run's demo job started. The demo job uploads no links, and a release whose demo
  job left no demo stops. The demo is uploaded first, since the docs link to it: where it can't be, or its address
  doesn't answer, a scheduled run leaves live docs from the same commit as they are, any other run uploads the docs all
  the same, and both end in an error. Releases from before the demo moved take their screenshots of a second build of it
  at `/demo/`, which is never uploaded.
- **Sites:** `templates/starter` is the default site, `templates/next` the same site as a Next.js app, and
  `examples/parish` a complete example. `create-goodfellow` copies any of them, leaving out build output and
  `turbo.json`. Both are workspace packages, so they run against the workspace's packages, and their `package.json`
  files use `workspace:*`, which `create-goodfellow` replaces with published versions. It then runs `npm install`
  (`installPackages()`) and makes the new folder a git repository on `main`, the branch the deploy setups build from
  (`initGitRepository()`), with everything in a first commit (`commitAll()`), after the install so `package-lock.json`,
  which `npm ci` needs, is in it.
- **Where editors sign in:** the setup page (`recommendedSignIn()`, with the `domain` choice) and `create-goodfellow`
  (`hasDomain()`, `chooseSignIn()`) ask whether the owner has a domain, start with an admin address where they do and
  `allowsAdminAddress()`, and otherwise mark the token broker recommended, leaving the admin panel at the site's address
  as the default. The admin panel says when editors' sign-in is within the site's pages' reach (`useSignInExposed()`) on
  the Security and Code tabs.
- **Planning a site:** what a new site's files are (published versions, the backend line, the host's setup file,
  recommended blocks, an admin address where `allowsAdminAddress()`) is worked out by `planSite()` in
  `@goodfellow-cms/core` (`site-setup.ts`), with no disk access, so `create-goodfellow` and the setup page make the same
  sites. Cloudflare Pages (`HOSTS["cloudflare-pages"]`, whose `files` are empty) gets setup files written for it by
  `cloudflareSetupFiles()` (`cloudflare-setup.ts`) in place of the template's: a `deploy.yml` with the nightly `update`
  job and a `rebuild` job that calls `CLOUDFLARE_DEPLOY_HOOK` when no update was published, and a `scheduled.yml` that
  dispatches it, or a `.gitlab-ci.yml` whose job is `update`, never `pages`, which GitLab would take for GitLab Pages.
  Cloudflare's build settings (no preset, `npm run build`, `dist` or `out`) are in its dashboard, not a file, since a
  Wrangler file takes those settings over. `outsideHost()` (`OutsideHost`) tells Cloudflare, Netlify, and Vercel sites
  apart by their setup files. Netlify (`HOSTS.netlify`, GitHub and GitLab only, never with a content repository yet)
  gets `netlifySetupFiles()` (`netlify-setup.ts`): `netlify.toml` (`netlifyToml()`: the build command and folder, Node
  22, an `ignore` command skipping `NETLIFY_SKIPPED_BRANCHES`, `GOODFELLOW_HOST`, and `NETLIFY_NEXT_PLUGIN_SKIP` for
  Next.js sites) and the same workflows or pipeline as Cloudflare's, which `hookHostSetupFiles()` writes for a
  `HookHost` (`CLOUDFLARE_HOOK_HOST`, `NETLIFY_HOOK_HOST`, with `NETLIFY_BUILD_HOOK`). Netlify's free plan counts each
  production deploy against a monthly credit limit that pauses every site when it runs out, which the docs' Hosts page
  says. Cloudflare Workers (`HOSTS["cloudflare-workers"]`, GitHub and GitLab only, never with a content repository yet)
  gets `cloudflareWorkersSetupFiles()`: the same workflows or pipeline for `CLOUDFLARE_WORKERS_HOOK_HOST` (the Worker's
  deploy hook, as `CLOUDFLARE_DEPLOY_HOOK`), and `wrangler.jsonc` (`wranglerConfig()`: `workerName()` of the site's
  name, which must be the Worker's, the build's folder as static assets with `not_found_handling: "404-page"`, and no
  `main`, so no code of the site's own runs there), with Wrangler at `WRANGLER_VERSION`, the company example's, in
  `devDependencies` (`withWrangler()`), since Workers Builds deploys with the site's Wrangler rather than downloading
  one each build, which took about 20 seconds; `outsideHost()` tells it from Pages by its setup files, which name
  Cloudflare Workers, never by `wrangler.jsonc`, which a Pages site can have too. Workers serves `_headers` (host rules
  included) and `_redirects` as Pages does, but its domains need their DNS on Cloudflare, so the setup page still
  recommends Pages. `create-goodfellow` reads the template, plans it, and writes the files.
- **Setup page:** the docs site's setup page creates sites in the browser, in two steps, both the docs' `SiteSetup`
  block with its `step`: `/new-site/` (`content/pages/new-site.json`, the Client Component `blocks/site-setup-form.tsx`)
  asks what the site is for, then the rest, mostly behind Advanced settings, and links to `/new-site/create/`
  (`content/pages/new-site/create.json`, `blocks/site-create-form.tsx`) with the choices in its query, where people sign
  in and create the site. `blocks/site-setup-choices.ts` holds the choices, their defaults (`withDefaults()`, which
  fills in only what people didn't choose), recommendations, warnings, and query (`choicesQuery()`, `parseChoices()`,
  which leaves values that aren't choices to the defaults), so both steps agree. Signing in keeps the choices in the
  tab's session storage, since GitLab comes back to its application's redirect URI without the query.
  `docs/scripts/starters.mjs` packs create-goodfellow's bundled templates, versions, and registry into
  `public/starters/` (ignored) before each docs build; with `GOODFELLOW_STARTER_LOCKFILES=1`, which `docs.yml` sets
  because it needs the versions on npm, it adds each starter's `package-lock.json`. The page plans the site with
  `planSite()`, then creates the repository through `githubSetup()` or `gitlabSetup()`. Full-stack sites have a page of
  their own (see Full-stack sites from the setup page below), for which `starters.mjs` packs the company example too.
- **Bundling:** `create-goodfellow`'s build copies the sites into its `templates/` folder
  (`scripts/bundle-templates.mjs`), only the files git keeps (`bundleTemplate()`), never the folder as it is, since a
  developer's copy holds secrets `.gitignore` leaves out, and stops where one still looks like a secret
  (`secretFiles()`), with every package's version in `templates/versions.json`. It also copies the built token broker to
  `templates/broker`, and the built block registry to `templates/registry`, which `--blocks recommended` (the default)
  installs from with `planInstall()`, so new sites need no download. It depends on them so Turborepo rebuilds it when
  they change. A new example needs adding there and to `TEMPLATES` in `scaffold.ts`.
- **Safer builds:** every GitHub workflow the starters have or `planSite()` and `separateSetupFiles()` write
  (`github-workflows.ts` in core: `githubUpdateJobs()`, `githubScheduledJobs()`; `task-setup.ts`:
  `githubTaskWorkflow()`) sets `permissions: {}` and gives each job only what it needs: jobs that run the site's code
  get `contents: read` and check out with `persist-credentials: false`, and jobs that publish, dispatch, or call deploy
  hooks run none of it. Sites' `.npmrc` sets `ignore-scripts=true`, which `create-goodfellow` bundles as `_npmrc`
  (`BUNDLED_NAMES`), since npm leaves `.npmrc` out of packages. GitLab gives every job in a project the same token, so
  this holds on GitHub only.
- **Full-stack sites:** `create-goodfellow --server cloudflare` (`createServerSite()` in `server-cli.ts`) makes a site
  from the company example, which `bundle-templates.mjs` copies into `templates/company/` from the files git tracks
  only, since its build and a developer's copy hold files that mustn't ship (`.dev.vars`). `planServerSite()` (core's
  `server-setup.ts`, with no disk access, for the setup page too) names its Worker, D1 database and KV namespace after
  the site (`workerName()`, replacing `TEMPLATE_WORKER`), puts its repositories in place of the example's placeholders
  everywhere but the README, whose first section lists them instead, and moves its content into `content-repository/`,
  which runs no workflows and holds no secrets: new photos reach the site with the code's nightly Deploy. In a terminal
  of the person's own, never in CI, it then offers `setUpCloudflare()` (`cloudflare-setup.ts`): wrangler's sign-in, the
  D1 database and KV namespace with their ids written into `wrangler.jsonc`, a build and deploy, `BETTER_AUTH_SECRET`
  made here and given on wrangler's standard input, `GOODFELLOW_GIT_TOKEN` typed into wrangler's own prompt, and
  `npm run new-admin`, each asked first, stopping at the first that fails. Programs run through a `Runner`, which tests
  replace. The docs' Full-stack sites on Cloudflare page describes it.
- **Full-stack sites from the setup page:** `/new-site/full-stack/` (`content/pages/new-site/full-stack.json`, the
  `SiteSetup` block's `full-stack` step, `blocks/server-site-form.tsx`) is a page of its own, which `/new-site/` links
  to, never a choice in the static sites' steps. It signs in to GitHub as `/new-site/create/` does (sharing `TokenForm`
  and its messages from `site-create-form.tsx`), plans the site with `planServerSite()` from the packed `company.json`
  (`madeBy: "page"`, with the site's address, or none, for the Worker's own on workers.dev), and creates the code
  repository with `more`, then the content's with a `link` whose only read is the code reading the content
  (`GOODFELLOW_CONTENT_KEY`). It makes a setup code in the browser (`newSetupCode()`, 120 bits) and writes only its
  SHA-256 into `wrangler.jsonc`'s vars (`setupCodeHash()`, `SETUP_CODE_VARIABLE`), shows the code once, and puts the
  site online with the person (`PutOnline` in `blocks/server-site-online.tsx`): the site's **publishing app**, a GitHub
  App of its own made through GitHub's manifest flow in a new tab (`publishingAppManifest()`, `appManifestFormAction()`,
  `convertAppManifest()` from `@goodfellow-cms/github/app`, an entry of its own so only what signs the app's tokens
  loads `universal-github-app-jwt`), whose id and key it saves as the code's secrets (`SetupAccount.saveSecrets()`,
  sealed as deploy keys' are) and keeps only in the tab's memory until `checkPublishingApp()` finds it installed on the
  content repository alone; GitHub sends both steps back to `/new-site/full-stack/app/` (the `SiteSetup` block's
  `app-return` step, `blocks/app-return.tsx`), which tells the setup page's tab on a `BroadcastChannel` (`APP_CHANNEL`,
  `appReturnOf()`, `appReturnFor()` in `blocks/publishing-app.ts`, heard only with the tab's own `state`); Cloudflare's
  token, pasted, saved as `CLOUDFLARE_API_TOKEN` and forgotten; then `SetupAccount.startWorkflow()` starts the example's
  **Set up Cloudflare** workflow (`setup-cloudflare.yml`: a job with the Cloudflare token finds the account
  (`CLOUDFLARE_ACCOUNT_ID`, `wrangler.jsonc`'s `account_id`, or the one account the token reaches, refusing several),
  makes the D1 database and KV namespace and says their ids, checked by their form, and, where `wrangler.jsonc` still
  has the example's address, the account's workers.dev subdomain from Cloudflare's API; one that runs none of the site's
  code writes them into `wrangler.jsonc`, the address only as a `workers.dev` one, pushes, and dispatches Deploy), with
  a link where the sign-in can't (the setup token's Actions write, which the owners' app has already); the page reads
  the Worker's address back from `wrangler.jsonc` (`SetupAccount.readFile()`, `workersAddressIn()`), and links to
  `/setup/` with the code in the fragment (`setupLink()`), which the example's form reads and takes out of the address
  (`codeFromFragment()`). The example's `/setup/` (`lib/first-admin.ts`, `app/api/setup/`) makes one admin, ever, with
  the code: only from the site's own pages, `SETUP_LIMIT` tries a network address, while no admin exists, under a
  `SETUP_DONE` row only one request can write (`claimRow()`), given back only where making the admin failed, through
  `createAdmin()` (`lib/admins.ts`, which `npm run new-admin` uses too), which writes `SETUP_DONE` before every admin it
  makes, as `d1AdminSql()`'s SQL does where it's not there (`/setup/`'s by turning its own claim into `setupUsedBy()`
  only while the row still holds it, read back, so none is made beside an admin the command made meanwhile), so the code
  makes none once the site has had an admin, whoever made them and whatever became of them. Retrying with the same
  sign-in, after the content's repository failed before GitHub made it, carries on with the code's repository, its setup
  code, and the answers it was made with (`Begun`); a sign-in connects only repositories it created, so after a reload,
  another sign-in, or a repository whose setup stopped part way, the page can't finish the site, and says which
  repositories it made, which the tab keeps as soon as the host has made each (`createSite()`'s `onCreated`, which every
  backend calls straight after making the repository, and GitHub's from the sign-in worker's `created` where the worker
  made it but couldn't finish) (`UNFINISHED_KEY`, never the setup code), and as maybe made from just before it's asked
  for, so a reload while the host hasn't answered says it may be there (`Unfinished.maybe`). Admins are made as readers
  and given the admin role once their password is saved, so a half-made one never counts as the site's admin. Its Deploy
  workflow writes and publishes `package-lock.json` where `package.json` names what it doesn't, with the starters' jobs
  (`githubLockfileJobs()`), building and deploying with the one it published, and Set up Cloudflare writes one for its
  own run, so a site made without one, as from a copy of the docs without lockfiles, still sets up; it skips itself
  until `wrangler.jsonc` names the database and cache (its `ready` job), gives the Worker `BETTER_AUTH_SECRET`, the
  publishing app's `GOODFELLOW_APP_ID` and `GOODFELLOW_APP_KEY`, and `GOODFELLOW_GIT_TOKEN` from the repository's
  secrets where they're there, and makes a session key on the first deploy where neither the repository nor the Worker
  has one (stopping where it can't read the Worker's secrets, rather than replace one). It runs each night too, so new
  photos go live, puts only main's newest commit online (its `ready` job and `deploy`'s first step), and gives the
  Worker the site's domain where its zone is on the account (Cloudflare's Workers domains API), only warning where it
  can't, since a domain with DNS records would otherwise fail every deploy. The example's server publishes with
  `gitToken()` (`lib/git-token.ts`): `publishingAppToken()`, hour-long installation tokens narrowed to the content
  repository and Contents, each made only once `publishingToken()` finds the installation on that repository alone (not
  `all`, no others, by `/installation/repositories` with a token that can only see them, revoked at once, and the app's
  only installation, by `/app/installations`) with no other permissions, or else `GOODFELLOW_GIT_TOKEN`.
- **Setup lines:** `create-goodfellow` turns on the commented-out `backend` lines in `goodfellow.config.tsx` and removes
  other hosts' setup files, so keep those lines and file names as they are in every site.
- **Shared files:** the examples' deploy setups, `.gitignore`, `.npmrc`, `src/styles.css`, `components.json`,
  `tsconfig.json`, `blocks/installed/index.ts`, and `plugins/installed/index.ts` must match the starter's; a test checks
  this. The Next.js starter has its own, which build with `next build` and publish `out/`.
- **Made-up content only:** examples use invented names, addresses (`example.org` email addresses and 555-01xx phone
  numbers), events and text, and pictures drawn for the purpose. Never use a real organization's details, photos, or
  copyrighted text such as modern Bible translations. Scripture comes from the Douay-Rheims Bible (Challoner revision),
  a Catholic translation in the public domain, and in Spanish from Torres Amat's translation (1825), also in the public
  domain.

## Sponsors

- **Where people sponsor:** GitHub Sponsors, under the `goodfellow-cms` organization. the organization's
  `goodfellow-cms/.github` repository's `FUNDING.yml` shows GitHub's Sponsor button on every repository without one of
  its own (so none has), every published package's `package.json` has `funding`, the docs header has a Donate button
  labelled Sponsor (`givingPage()` names GitHub Sponsors for `github.com/sponsors/…`), and the docs footer and the
  README link there.
- **The list:** `.github/workflows/sponsors.yml` runs `docs/scripts/sponsors.mjs` each day with the `SPONSORS_TOKEN`
  secret (a classic token with `read:org` and `read:user` from an owner of the organization), which reads GitHub
  Sponsors (`SPONSORS_QUERY`) and writes `.github/sponsors.json` and the README's section between `README_START` and
  `README_END`. `sponsorsList()` (`docs/scripts/sponsors-list.mjs`, no dependencies, so the workflow needs no install)
  sorts sponsors into `TIERS`: Patron ($500 a month, a large logo) and Organization ($100, a logo), both linking to
  their website, and Backer ($25, or a one-time gift of `ONE_TIME_BACKER` within `ONE_TIME_DAYS`) by name; Supporters
  ($5) get GitHub's badge only, and private sponsorships are never listed. Logos are GitHub profile pictures, and
  `.github/sponsor-overrides.json` changes a sponsor's name, address, or logo, or hides them. Neither the README section
  nor the docs' list shows until someone is listed. `master` takes changes only through pull requests, so the workflow
  opens one and merges it, which needs Actions allowed to create pull requests in the repository's settings.
- **The docs site:** the home page's Sponsors block (`docs/blocks/sponsors.tsx`) shows `.github/sponsors.json` as
  `docs.yml` copies it from `master` over the release it builds, so the list is current while the rest matches npm, and
  `sponsorsScript()` brings it up to date from `SPONSORS_RAW_URL` as the page loads, drawing only what `cleanSponsors()`
  keeps. Change the file's shape only with `SPONSORS_VERSION`.

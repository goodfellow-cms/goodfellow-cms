# create-goodfellow

## 0.18.2

### Patch Changes

- b6f8dc7: New full-stack sites, which start from the company example, mark the sign-in form's email box as the user name, which password managers look for, and iPhones no longer zoom the page in when readers tap a box in the site's account forms.
- Updated dependencies [c728e72]
- Updated dependencies [d280280]
- Updated dependencies [1234490]
  - @goodfellow-cms/core@0.18.2

## 0.18.1

### Patch Changes

- 08d0a1c: Publishing is faster. `goodfellow build` makes the site's, the editor's, and plugins' bundles at once rather than one after another, and looks for each time zone's clock changes once rather than for every event. GitHub Pages workflows for new sites notice sooner that a publish is live. Existing sites can copy the `reporting_interval` and `error_count` lines at the end of the starter's `.github/workflows/deploy.yml`.
- f2f5f9f: New full-stack sites, which start from the company example, ask readers for their name when they choose their password rather than when they sign up, and let each account go to Stripe's pages, and come back from them, 10 times each in ten minutes.
  
  The sign-in Worker's rate limit counts one connection's IPv6 addresses as one.
- de65697: On GitHub Pages, publishing again while the last publish is still being built no longer waits for it: the newer build, which includes both, takes its place. This comes with new sites' setup files. For an existing site, a developer can copy the starter's `.github/workflows/deploy.yml`.
- Updated dependencies [08d0a1c]
- Updated dependencies [a7b83de]
- Updated dependencies [a06cd2b]
- Updated dependencies [edae184]
- Updated dependencies [ae2d60a]
- Updated dependencies [de65697]
- Updated dependencies [d6173e8]
- Updated dependencies [bfb617d]
- Updated dependencies [64d39c5]
- Updated dependencies [05193c5]
  - @goodfellow-cms/core@0.18.1

## 0.18.0

### Patch Changes

- 6c2cacc: New sites from the starters and the examples get their updated design: new logos, a clearer second button on the home
  page, and, in the company example, its own name, colors, dark mode, and fonts.
- be12ecd: GitLab's publish job and plugin task jobs now start from a fresh clone of the project every time, rather than a folder an earlier job may have used on the same runner. The publish job also gives git a home folder of its own and runs no git hooks in any git command, the lockfile's commit included, and its SSH command quotes the paths of its key and known hosts. The plugin task jobs on GitLab and Bitbucket install Goodfellow's task runner into a folder of the job's own, removed when the job ends, and on every host without the runner user's npm settings or cache. New sites get these settings from the starters. Updates from the admin panel don't change an existing site's `.gitlab-ci.yml` or `bitbucket-pipelines.yml`, so a developer brings them up to date from a new copy ([Upgrading an older site](https://goodfellowcms.com/docs/upgrading#bringing-setup-files-up-to-date)). Adding `variables: { GIT_STRATEGY: clone }` to those jobs alone gives them the fresh clone, but not the rest.
- f2f4981: Goodfellow's Next.js sites use Next.js 16.5.2, Next.js's security release for 16.5, and updates now keep existing Next.js sites on it. `goodfellow-next update`, the nightly update, and the Updates screen move `next` (with `eslint-config-next` and `@next/*` packages on the same release) to the release Goodfellow's Next.js sites use (`SITE_NEXT`), where the site still has one Goodfellow's starter wrote (`EARLIER_SITE_NEXT`: 16.3.8, 16.4.1, 16.4.3, 16.4.5, or 16.5.1). A release or range of Next.js the site chose itself is left alone, as site-chosen overrides are, and going back to an older Goodfellow release never moves Next.js back. Where Goodfellow is already up to date, the update moves only Next.js, once the Goodfellow release the site has installed is three days old, and publishes it as "Update Next.js to …", so sites get 16.5.2 the night after they install this release.
  
  The check that publishes the nightly update now lets it change Next.js's packages to plain versions. Sites' setup files keep the check they were made with, since updates can't change them, so on a site whose check is older, the update still installs Goodfellow, leaves Next.js as it is, and the Updates screen says that Next.js waits until a developer brings the setup files up to date, after which updates move it by themselves. Setup files that can't be read keep Next.js where it is too, rather than stopping the update, and the Updates screen says when Next.js waits for a later night. New sites, and the company example, start on Next.js 16.5.2.
- 140515d: A few readers now stop early on input far bigger or deeper than real content, rather than taking a long time over it:
  
  - **Markdown front matter** with more than 100 YAML anchors (`&`) and aliases (`*`) isn't read: an entry says its front matter can't be read, and the Markdown import lists the file as one whose front matter it couldn't read.
  - **SVGs** whose elements nest more than 256 deep, counting the `svg` element and a self-closing one at the bottom, aren't taken as clean, so a server refuses them in the media library, as it does other SVGs that skipped the admin panel's cleaning.
  - **The sign-in worker** reads no more than 64 KiB of a request's body, answering 413 past that, and no more than 64 KiB of its setup page's forms.
  - **The company example's Stripe webhook**, which full-stack sites start from, reads no more than 4 MiB of an event, answering 413 past that.
  - **`boundedText()`**, from `@goodfellow-cms/core/server`, reads a request's or an answer's text no further than a limit, and lets go of a body that says it's larger without reading it, without waiting on a clone of the request that nobody reads. The sign-in worker and the company example both use it.
- c80b0b3: Goodfellow uses Puck 0.24.3 (from 0.24.1), which includes Puck's fix for sanitizing richtext fallback HTML (`GHSA-39mc-c4jc-8q4q`), retains the selected item when switching viewports, fixes dragging in Firefox, keeps inline edits syncing after keyboard undo, avoids duplicate drawer items and nested interactive aria attributes in the outline, and fixes nested slot and `resolveFields` handling. Puck's `@puckeditor/cli` pin (`PUCK_CLI`) moves to `0.25.0-canary.8b6e0f33` (the release tagged `latest` when 0.24.3 was published), with the previous pin recorded in `EARLIER_SITE_OVERRIDES` so `goodfellow update` updates older sites' overrides while leaving any site-chosen pin alone.
- 5f05130: Automatic updates install only Goodfellow releases built by its release workflow on master, and a plugin or theme installed early must have been built from the same branch as the release the site had, or from a tag of the same form where that was, and the admin panel offers only those, asking npm again where a site's record of the release it had doesn't say which branch or tag that was built from. The sign-in service's weekly update takes only releases built on master too.
- f5dc46f: Sites install semver 7.8.6 or later with sharp, which fixes GHSA-rfgr-cjwv-66j6: new sites get the override, and `goodfellow update` adds it to existing sites' `package.json`. The sign-in service's Deploy to Cloudflare copy gets the same override, with semver 7.8.6 in its lockfile.
- 06187a5: The sign-in service's setup page refuses a Cloudflare token that reaches a worker of the service's name in more than one account, or more than 20 accounts, and asks for a token for the one account it was deployed to. Each deploy gives the service a random `WORKER_ID`, and the setup page takes only the worker that has it for itself. The setup pages that `pnpm run setup` opens on this computer, for the sign-in service and the Claude connector, now open only at the address the setup prints, with its key, and show themselves only in the browser that first opened them; a browser that keeps no cookies is told to use one that does, and each problem is said once in the terminal, or once for each app where GitHub came back to a browser without the cookie. If the setup page finds the service under another `WORKER_ID`, as while a new deploy takes over, it asks to try again in a minute. The sign-in service also limits each address to 60 checks, sign-ins, token renewals and session exchanges a minute with Cloudflare's rate limiter, counted for each worker on its own.
- 80a0e6a: The sign-in service's Deploy to Cloudflare copy installs ws 8.23.1 with its Wrangler, through the same override sites have for miniflare's ws, which fixes GHSA-37g9-w4hg-h9qr.
- e65bfe8: Publishing an update now checks `content/updates.json` too: an update may only add the release it went back from to `skip`, or take out the release it chose, as `goodfellow update` does, leaves `automatic` as it was, and writes only values the file's settings can read, its `version` included. Sites made before this keep the earlier check in their workflows until they copy the new one from the starter.
- Updated dependencies [b0d3156]
- Updated dependencies [be647df]
- Updated dependencies [80aca2d]
- Updated dependencies [93c9882]
- Updated dependencies [fb1de2d]
- Updated dependencies [5c51c98]
- Updated dependencies [6b5ecf4]
- Updated dependencies [8947a60]
- Updated dependencies [41e6e01]
- Updated dependencies [be12ecd]
- Updated dependencies [38350d1]
- Updated dependencies [9b62121]
- Updated dependencies [febec70]
- Updated dependencies [ecce389]
- Updated dependencies [d0a6b5e]
- Updated dependencies [bf8f183]
- Updated dependencies [f2f4981]
- Updated dependencies [573c033]
- Updated dependencies [140515d]
- Updated dependencies [d0853f2]
- Updated dependencies [c607944]
- Updated dependencies [c80b0b3]
- Updated dependencies [5f05130]
- Updated dependencies [a757814]
- Updated dependencies [bf97ed9]
- Updated dependencies [f5dc46f]
- Updated dependencies [76a3aea]
- Updated dependencies [bab23e3]
- Updated dependencies [e65bfe8]
- Updated dependencies [997d7e0]
  - @goodfellow-cms/core@0.18.0

## 0.17.0

### Patch Changes

- e3c0e07: New Next.js sites, and the company example, use Next.js 16.5.1, whose builds are faster. Goodfellow's own sharp moves to 0.35.6, the release Next.js 16.5 asks for, so a Next.js site installs one copy of it rather than two. Sites made before keep the Next.js they have until a developer moves it on.
- 10c0660: Full-stack sites made with `--server cloudflare` count sign-ups and setup tries by one network address from `CLIENT_IP_HEADER`, never a list such as `x-forwarded-for`'s, IPv6 by its first 64 bits, and keep only a hash of it keyed with the site's secret, saying in their logs where they have none to count by. The payments error page links back only to the site's own pages and runs and loads nothing, members' versions of pages are found however `.` and `..` spell their address, escaped slashes before them included, the members' cookie is `Secure` behind hosts that end HTTPS before the server and plain only on a private network's whole addresses, where a phone tries the site over `http:`, the payments error page links back behind those hosts too, an invitation makes a reader an editor only under the lock their own links are used under, and only while they're still a reader, leaving the reader's link and account as they were where it fails partway, unless someone else wrote to the account since (keeping the invitation's name too where someone else took its turn), and refusing an account removed meanwhile, a sign-up sends its link only while the account is still a reader's, letting go of the lock never fails a change that's already made, while changing a role waits for the same lock, both renewing it just before each write, so one that ran past its turn changes nothing and an invitation that stalls after changing the account retires no link made meanwhile, one whose turn ran out while nobody took it goes on, and Better Auth's `/update-user` is closed, since nobody changes their name or picture on the site.
- 65a63ac: Fix findings from a security review of the Claude connector, the AI server, `next dev`, and the sign-in service's updates. The connector's screenshots load only the site's own address and public `https://` ones, never a development server's API but for what pages read, however its path is spelled, every request going through a proxy of the connector's own that resolves each host and refuses this computer and private networks before connecting, redirects included (the site's own address resolved once, as it starts, and asked over plain http only for what pages may read), with `isPrivateHost()` covering NAT64, 6to4, IPv4-compatible, benchmarking, multicast, and reserved addresses, block service workers and other windows, take no picture of a page redirected onto this computer or its network, hand a draft's files only to the site's own preview page, checked again as they're handed over, and start the browser with only the variables it needs. Its `publish` refuses drafts that change code, owners' settings, owners-only block settings (those of blocks only templates have included), or who can see a page, while publishing what `update_settings` writes where Site settings leaves out a setting with a default, and `delete_page` and `move_page` refuse pages only members see; `get_synced_block` checks its language against the draft's languages. The AI server sends answers on only as JSON, event streams, or plain text, with `nosniff`. `next dev`'s local backend checks every port `next dev` may answer on before answering, the one Next.js took read from its process whatever a request names. The sign-in service's updates check a release's provenance before unpacking it, and read attestations only from npm.
- 7667ff8: `goodfellow dev` and `goodfellow preview` send the headers hosts send. The media library's SVGs are sandboxed, at any spelling of their address, the preview's files and the dev server's media, admin panel, and frames say `nosniff`, the admin panel can't be framed by other sites, and the preview follows the build's `_headers` rules. Both serve only files inside their folders, even where a link in them leads elsewhere, and each frame's files come only from its own folder. The preview listens only on this computer unless it's given `--network`, and answers only `GET` and `HEAD`. An address the dev server can't read no longer stops it.
  
  A site whose editors sign in at a token broker can now use the editor on Cloudflare, Netlify, and Vercel. The editor's frames had refused to load under the broker's page. On Vercel, the header rules keep the site's own Content Security Policy where another rule replaces it, and the admin panel's rules hold at every address it opens at, `/admin` and `/admin.html` included. A static site on Vercel gets these by copying the starter's `vercel.ts`.
  
  `create-goodfellow --broker` with `--content` points the sign-in page at the content's repository, and every way of making a sign-in page refuses a domain other sites share, or one that isn't a domain, in any case. `--plugin` lists everything a plugin asks for, in plain text, and, run at a terminal without `--yes`, asks before installing it (with `--yes`, or where its input isn't a terminal, naming the plugin approves it). A sign-in page's domain is checked before anything is written. Build logs print an editor's page title on one line, with GitHub Actions' older `##[` commands broken up.
- Updated dependencies [c088d09]
- Updated dependencies [c2e4390]
- Updated dependencies [b1b6f43]
- Updated dependencies [6ae3cee]
- Updated dependencies [65a63ac]
- Updated dependencies [ed34449]
- Updated dependencies [7667ff8]
- Updated dependencies [e3427ab]
- Updated dependencies [2b2c52c]
  - @goodfellow-cms/core@0.17.0

## 0.16.0

### Minor Changes

- cba9d2f: Cloudflare Workers is a host of its own beside Cloudflare Pages: `npm create goodfellow -- --host cloudflare-workers`, and the setup page, give a site `wrangler.jsonc`, which has Cloudflare serve the files the build writes, Wrangler to deploy them with, and the same nightly update and rebuild as Cloudflare Pages, through the Worker's deploy hook. The admin panel tells a Workers site from a Pages one, for its domain steps, the admin address check, and the note on videos. The steps for Cloudflare Pages now say how to reach Pages from Cloudflare's Create application page, and to turn on its build cache. `fakeGitHub()`'s `cloudflare.workers` simulates Workers Builds' check run, which comes only once a build is done.
- 6d41d87: Builds keep the smaller copies of the media library's photos between builds, so a publish makes copies only of photos that are new or changed: each copy is kept by a hash of the photo, its width, and sharp's release and settings, in `node_modules/.cache/goodfellow/` for `goodfellow build` and `.next/cache/goodfellow/` for Next.js, or in the folder `GOODFELLOW_CACHE_DIR` names. New sites' GitHub Pages builds keep that folder, and the Next.js starter's keep Next.js's whole cache, which took a build from about 25 seconds to 7; their GitLab Pages job keeps it in a cache of its own. Existing sites keep their workflows until a developer copies the starter's.

### Patch Changes

- fc74817: Sites' overrides now take glob 14.0.6, minimatch 11.0.8, ws 8.23.0 (under happy-dom, and under wrangler's miniflare and Vite plugin on full-stack sites), and fflate 0.7.5 (under satori, which vinext brings full-stack sites), which fix security advisories. Updates move older sites' overrides to them, and install again the copies their lockfile keeps that the overridden packages use, wherever npm put them, where the override no longer takes their release.
- Updated dependencies [fc74817]
- Updated dependencies [cba9d2f]
- Updated dependencies [072533d]
- Updated dependencies [83dab8a]
- Updated dependencies [6d41d87]
- Updated dependencies [e9d4a9a]
- Updated dependencies [203af32]
- Updated dependencies [c37a2eb]
- Updated dependencies [c7a6b1e]
- Updated dependencies [635516b]
  - @goodfellow-cms/core@0.16.0

## 0.15.1

### Patch Changes

- 4ebfa16: Goodfellow uses Puck 0.24.1, which fixes a crash in the rich text editor, shows headings in Puck's heading outline as soon as a page opens, hides the sidebar's resize handle while the sidebar is closed, and removes resize listeners when the editor closes. Puck 0.24.1 depends on its own command line, `@puckeditor/cli`, at whatever release is newest, which so far is always a test release, so sites' `package.json` overrides pin it to the one that was newest when 0.24.1 was published (`PUCK_CLI`); `goodfellow update` adds the override to older sites, and moves it on when a later release pins another, leaving a pin a site chose itself alone. Nothing on a site's pages, its builds, or the admin panel runs it.
- Updated dependencies [4ebfa16]
  - @goodfellow-cms/core@0.15.1

## 0.15.0

### Patch Changes

- 993e079: New sites made with `npm create goodfellow -- --server cloudflare` keep installing with Node 22's npm when vitest releases a new version. The site's `package.json` takes vitest 5.1.1 or any later 5.x release, where it named one release exactly: npm 10 stopped with `Cannot read properties of null (reading 'edgesOut')` once a newer one was out.
- f026d10: Security and correctness fixes:
  
  - In Custom HTML used exactly as written, an item's value no longer goes into an address the page design itself starts with `javascript:` or `data:`, where the browser would run it.
  - The full-stack example's deploy job downloads what the build made into a folder of its own, and takes only `dist/` and the build's config from it, so a file of the build's own, such as a `.env` that sends wrangler's requests elsewhere, never reaches the job that holds the Cloudflare token. Sites made before this keep their `.github/workflows/deploy.yml`: copy the example's download step, with its `path`, its **Check what the build handed over** step, and `scripts/check-build.ts`.
  - With an admin address, builds stop at a file that starts as a page does under a name that doesn't say so, such as a `.txt` that starts `<html>`, which GitLab Pages would serve as a page, and guard more kinds of XML file. The media library refuses such files, a site import leaves them out, and the token broker asks before publishing one.
  - A Bluesky post's address with a stray `%` no longer stops its page, or a static site's build.
  - A theme's install screen lists every address its header and footer would load, whatever it ends in, and in `srcset` (read as browsers read it, commas and character references included) or unquoted attributes, and no longer counts links or words that are an address.
  - Plugins' build steps and tasks can't be given `.env` files, `.git`, `.npmrc`, or `.netrc` in another letter case or a Windows short name, a link to one, outside the site, or to nowhere, or a folder holding one, a link out of it, or a folder that can't be read, and a plugin can't keep the site's media unless that was approved.
  - A site import says when pages come in with blocks set as only owners would, such as Custom HTML used exactly as written, or with a visit counter's script.
  - A publish that would leave a content file the site can't read is stopped, naming the file in the admin panel's language, with the technical reason behind Details, unless someone else's change had already left it so.
- Updated dependencies [f026d10]
- Updated dependencies [a316f44]
- Updated dependencies [638710d]
- Updated dependencies [6f369f4]
- Updated dependencies [76e37ae]
  - @goodfellow-cms/core@0.15.0

## 0.14.1

### Patch Changes

- 9a87431: New sites made with `npm create goodfellow -- --server cloudflare` install with Node 22's npm again. npm 10 crashed resolving the company example's vitest 5.1.0 once vitest 5.1.1 came out, so the example now uses 5.1.1. Sites made before keep the packages their lockfile names, which npm 10 installs as they are. The same crash stopped the docs from deploying, since the setup page's starters are written with Node 22's npm too.
- @goodfellow-cms/core@0.14.1

## 0.14.0

### Patch Changes

- ddac2ff: `create-goodfellow`'s build copies the starter and the parish and Next.js examples from the files git keeps, as it already did the company example, so a `.env.local` left from trying a plugin, or anything else `.gitignore` leaves out, can never be published with it. The build also stops where a bundled template still has a file that looks like a secret (`.env`, `.env.*`, or `.dev.vars`, but for their `.example` files).
- e183eb6: Full-stack sites' **Deploy** workflow checks what the build job built before the deploy job, which holds the Cloudflare token and the site's keys, gives it to wrangler. The build runs the site's code and every package it loads, and wrangler follows the config it writes, which could name a command to run before uploading, or files outside `dist/` to upload with the Worker, such as the deploy's own environment. The new `scripts/check-build.ts` takes the build's config only where it's `wrangler.jsonc`'s, leaving none of its settings out, with the build's own files in `dist/` and no links. It doesn't read the Worker's code, which runs with the site's keys, so a hostile package could still put code there. Sites made with `create-goodfellow --server cloudflare` or the full-stack setup page before this release keep their copy: copy the example's `scripts/check-build.ts` into the site's code repository, and add its **Check what the build handed over** step to the deploy job in `.github/workflows/deploy.yml`, after the build's files are downloaded and before `npm ci`, keeping the site's own content repository and other settings in the file.
- 4c727cd: In the full-stack example, signing up again for an account that hasn't chosen a password yet takes the name typed with the link it sends, so whoever signed up with someone's address first no longer chooses the name that person's account keeps, a sign-up past the account's share of emails changes nothing, and password reset emails greet nobody by name.
- 3c311f4: Full-stack sites made on the setup page now publish with a GitHub App of their own, which the page makes and installs on the content repository alone, so nobody makes or renews a token by hand. `@goodfellow-cms/github/app` makes the app's manifest and turns GitHub's answer into its key (`publishingAppManifest()`, `convertAppManifest()`), and gives the site's server hour-long tokens for the content repository only (`publishingAppToken()`), each made once the installation is checked: not on all repositories, on no others, and with no permissions besides Contents (`publishingToken()`, `checkPublishingApp()`, `PublishingAppError`).
  
  The setup page saves the app's key and the Cloudflare token you paste as the code repository's secrets and starts Set up Cloudflare itself, through `SetupAccount`'s new `saveSecrets()`, `startWorkflow()`, and `readFile()`, and links to the site's `/setup/` page with the setup code in the address's fragment, which the page takes out at once.
  
  The company example, which `--server cloudflare` starts from, publishes with the app's `GOODFELLOW_APP_ID` and `GOODFELLOW_APP_KEY`, or else `GOODFELLOW_GIT_TOKEN`. Its Deploy workflow runs each night, so new photos reach the site, puts only the main branch's newest commit online, and gives the Worker the site's domain where its zone is on the Cloudflare account. Set up Cloudflare finds the account the token is for and writes its id into `wrangler.jsonc`. The content repository no longer has a workflow or a token that starts the code's builds (`deploySiteWorkflow()` is gone).
- 9b82bf3: New Next.js and full-stack sites start with Next.js 16.4.5, which fixes GHSA-mfr8-8qww-v76h. Sites made before keep the Next.js release they have, since updates change only Goodfellow's packages: run `npm install next@16.4.5` in the site's folder.
- adb8e2c: Goodfellow's setup page creates full-stack sites on a page of its own, `/new-site/full-stack/`, which the static sites' page links to: it creates the code and content repositories on GitHub from the company example, connects them, and lists what's left on GitHub and Cloudflare. Core's `newSetupCode()` and `setupCodeHash()` make the site's setup code, whose SHA-256 alone `planServerSite()` writes into `wrangler.jsonc` (`setupCodeHash`), and `madeBy: "page"` says in the README that the setup page made the site.
  
  The company example, which `--server cloudflare` starts from, makes its first admin at `/setup/` with that code, once, while it has no admin. Its new **Set up Cloudflare** workflow makes the D1 database and KV namespace, names them in `wrangler.jsonc`, gives a site without an address of its own the Worker's on workers.dev, and starts the Deploy workflow. Deploy skips itself until they're named, gives the Worker `BETTER_AUTH_SECRET` and `GOODFELLOW_GIT_TOKEN` from the repository's secrets, and makes a session key on the first deploy where the Worker has none. The content repository's workflow says, rather than fails, until its token is added.
- fd35770: The sign-in service's Deploy to Cloudflare copy updates itself only to a newer release: the highest version that's been out a day, never past npm's latest tag or a deprecated release, never one lower than it has, and only where npm's signature and provenance show Goodfellow's own release workflow built it.
- Updated dependencies [718f2e9]
- Updated dependencies [47d580a]
- Updated dependencies [31abc4e]
- Updated dependencies [3c311f4]
- Updated dependencies [29abe52]
- Updated dependencies [b11c956]
- Updated dependencies [8c3a822]
- Updated dependencies [8d24eda]
- Updated dependencies [adb8e2c]
- Updated dependencies [28469ad]
  - @goodfellow-cms/core@0.14.0

## 0.13.0

### Minor Changes

- d3b061d: `create-goodfellow --server cloudflare` makes a full-stack site from the company example: editors sign in with the site's own accounts, on a Cloudflare Worker with a D1 database, with its code and content in GitHub repositories of their own. In a terminal, it then offers to put the site online with wrangler, step by step: signing in, the database and cache, a deploy, the secrets, and the first admin. Core's `planServerSite()` plans the site's files with no disk access, and `@goodfellow-cms/core/node` exports `commandToRun()`.

### Patch Changes

- 0b3b3b7: The sign-in service can sign as its GitHub Apps with the private keys GitHub gives them. GitHub gives them as PKCS#1, which Workers' Web Crypto can't read, so every token the service made failed, and editors and the setup page saw that it was unavailable. It now converts them itself, so services already set up work once they're updated, and the Claude connector service does the same.
  
  It also waits for GitHub to let the owners' app reach a repository the setup page has just created, for up to about 15 seconds, instead of saying it's unavailable and leaving the new repository with only its README. A token for a repository GitHub can't reach yet is no longer asked for again without the Secrets permission, so the setup page gets Secrets wherever the owners' app has it. When GitHub answers in a way the service doesn't expect, its logs now say which request GitHub refused and what GitHub said, never with a token.
- Updated dependencies [d3b061d]
  - @goodfellow-cms/core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [0306a3f]
- Updated dependencies [e21c530]
- Updated dependencies [2c1b773]
- Updated dependencies [4a2cffd]
- Updated dependencies [3e63b37]
- Updated dependencies [67863e4]
- Updated dependencies [d1d54cc]
  - @goodfellow-cms/core@0.12.0

## 0.11.0

### Minor Changes

- 3184524: Goodfellow uses Puck 0.24.0. In the editor, each block's toolbar has a drag handle, so a large block such as a section can be moved without dragging the block itself. A page's settings are in groups: the title, description, and whether search engines show the page come first, the rarer search engine settings are in **More for search engines**, which starts closed, and the image, picture size, and link preview are under **Sharing**; a collection's page design has the same. A site's own blocks can use Puck's new checkbox fields, which the AI assistant, the Claude connector, and the checks of what an editor hands back know: their value is a list of the chosen options.

### Patch Changes

- a428752: The commit hint printed when git doesn't know your name yet is two commands, since Windows PowerShell 5.1 has no `&&`.
- c4ecba5: On GitLab, the job that makes the nightly update or writes a plugin's lockfile, which runs the code of every package the site installs, no longer publishes. The starters' `.gitlab-ci.yml` makes them in a `prepare` job, which only commits, and a `publish` job that runs none of the site's code checks they change only what an update or a lockfile does and publishes them with a deploy key of its own, whose private half only that job gets. Turning on updates on the Updates screen adds the key, lets it publish to the main branch, and turns off job token pushes; the setup page does the same for a code project it creates. A developer copies the starter's `.gitlab-ci.yml` to an older site, after which an owner turns updates on again.
  
  On Bitbucket, the pipeline steps that run the site's code (the lockfile, the nightly update, and plugins' tasks) now ask only to read the repository, so their token can't publish, and a step after each, which runs none of the site's code, checks what they committed and publishes it, as on GitHub. Where the main branch has branch restrictions, add main under its Pipelines write access. A developer copies the newer `bitbucket-pipelines.yml` to an older site.
- f6fcc1a: Goodfellow's documentation is now at https://goodfellowcms.com, and the links the packages give, in their READMEs, the admin panel's help links, and the Claude Desktop extension, go there. The old address, https://goodfellow-cms.github.io/goodfellow-cms/, sends people to the same page at the new one.
- d813bd5: The backends', the command line's, the Claude connector's, create-goodfellow's, and the token broker's English use the Oxford comma in lists ("GitHub, GitLab, or Bitbucket").
- d7098cb: New sites start with React 19.3.1. Vite builds that bundle Goodfellow's Node code, such as vinext's for Cloudflare Workers, no longer fail on it.
- e3678d8: Security fixes from the November code review:
  
  - The sign-in service sends a sign-in back only to the admin panel (or the token broker's page), never to another page at the site's address, where an editor's redirect could pass it on to another site, and a link can no longer keep an owner signed in for longer.
  - The Comments block shows Garrul's comments only from the address in Site Settings, which only owners change, since Garrul's script comes from wherever its address says.
  - A token broker asks before publishing a file for the media library that can hold code: an SVG picture, or anything that isn't a kind the media library takes, such as a page or a script.
  - Builds refuse a page whose comment a browser would end before the admin address's guard (`<!-->`, `<!--->` or `--!>`).
  - Plugins' tasks install Goodfellow's task runner at the exact release the site's lockfile has, with nothing npm published more than a day after it. New sites get it in their setup; an update can't change a site's workflows, so an existing site that runs plugins' tasks gets it by copying the starter's `.github/workflows/plugin-task.yml`, or the `plugin-task` job of its `.gitlab-ci.yml`, over its own.
  - Bitbucket invitations match a member by their account or username before the name they show, and refuse a name more than one member uses.
- 0255dbc: More fixes from November's security review:
  
  - The local backend in `goodfellow dev` and `next dev`, and the Claude connector's folders, never follow a link inside an editable folder to files outside it; the folders themselves may still be links, as a content repository's are.
  - The Claude connector's screenshots run the browser in Chrome's sandbox, without the connector's tokens in its environment.
  - A plugin can't ask to read `*`, `.git`, or files of secrets such as `.env.local`, or for Goodfellow's own `GOODFELLOW_` variables.
  - Bitbucket sites' lockfile step publishes `package-lock.json` only once every new package comes from npm's registry, as GitHub's and GitLab's do. Sites made by an earlier release keep their `bitbucket-pipelines.yml` until it's copied from a new site's.
  - WordPress imports take only web addresses for attachments, and importing on a computer downloads them only from public `https://` addresses or the site it was read from, no larger than the upload limit.
  - Expo apps open redirects to other sites only over the web, and take the site's base path only where it's a path.
  - Cleaning an SVG's CSS goes on until taking out an `@import` or `url()` can't join what's around it into another, and leaves the CSS out whole where something would still load from elsewhere, as an unfinished `url(` would.
  - Rich text can't take an id Goodfellow's own scripts look up by spelling it with character references, such as `&#103;f-consent`.
  - A full-stack site's AI proxy (`aiServer()`) sends on only the fields the AI assistant sends: Claude's own models, answers no longer than the assistant asks for, text messages and structured answers, and only its beta, so an editor can't spend the site's key on tools, files, or other models. `models` on a service's key limits the models editors may ask for.
  - GitLab and Bitbucket sites list and close only their own repository's merge and pull requests as drafts' reviews, never one from a fork that uses a draft's branch name.
  - The sign-in worker that `create-goodfellow` carries, which owners deploy, takes its setup page's forms only from that page, and always writes a new session key while it's being set up.
  - The token broker publishes a draft with exactly the changes it checked, so nothing added to the draft in between goes live unchecked, and frames the admin panel at the screen an address names without what a sign-in brought back, such as the sign-in worker's grant or Bitbucket's token.
  - The Claude connector reads a site's description as builds read other sites' files: from public `https://` addresses only (or a folder's development server), no larger than 5 MB, and within 15 seconds.
  - A plugin installed from the admin panel runs its tasks only from its own package, so a task's description can't send its secrets to a file of the site's.
  - The nightly update no longer changes blocks from Goodfellow's registry, and its publishing job on GitHub refuses `blocks/installed/`, `components/`, `lib/`, and `hooks/`, since the job that made the update ran the site's packages, which could have written code there. The Blocks screen offers **Update** where a newer version of an added block is ready, and `goodfellow update --blocks` (or `goodfellow-next update --blocks`) updates them all. GitHub sites made by an earlier release keep their workflow's older check until it's copied from a new site's, since updates can't change workflows.
- 749d66b: Security fixes from the second November review:
  
  - Markdown items show text after an inline `<kbd>`, `<code>`, `<pre>`, or `<script>` tag as text, where it could carry live HTML onto the site's pages.
  - A full-stack site's server publishes only on top of the live site as it is now, whatever revision the browser names, so a change waiting for review can't come along with an editor's own; the GitHub backend checks the same before every commit, moves the branch only from that commit in the same request, and takes only commits' ids as revisions.
  - The sign-in service finishes a sign-in only in the browser that started it, so a link to GitHub that someone else started can't send an owner's sign-in to them. New sign-in services get it; an existing one gets it with its next weekly update, or by copying create-goodfellow's `templates/sign-in/` over it.
  - `next dev`'s local backend answers nothing while other computers can reach the development server, and the Next.js starter starts it with `next dev --port 4321 -H 127.0.0.1`. On a site made by an earlier release, change the `dev` script in `package.json` to that.
  - Publishing a draft refuses one that changes files the admin panel never edits, such as the site's configuration, packages, or workflows (anything outside its content, its media, and the folders the admin panel installs blocks and plugins into), which only reach a draft when someone saves them there on the site's host, and publishes exactly the changes the admin panel's **Publish all** and Claude's `publish` checked, media included.
  - A token broker makes each change again before checking it, so the change it checks is the one it publishes, and checks the changes a draft is asked to publish, and theme and plugin records written as bytes.
- Updated dependencies [b26b5ae]
- Updated dependencies [f4a0a43]
- Updated dependencies [44a825d]
- Updated dependencies [810503b]
- Updated dependencies [c4ecba5]
- Updated dependencies [f6fcc1a]
- Updated dependencies [ec40324]
- Updated dependencies [c39766d]
- Updated dependencies [5f09d89]
- Updated dependencies [f287d1c]
- Updated dependencies [3184524]
- Updated dependencies [d7098cb]
- Updated dependencies [bc2f3bd]
- Updated dependencies [7698210]
- Updated dependencies [6210740]
- Updated dependencies [e3678d8]
- Updated dependencies [c7c70ef]
- Updated dependencies [0255dbc]
- Updated dependencies [749d66b]
- Updated dependencies [3bcdfa1]
- Updated dependencies [db80e2f]
  - @goodfellow-cms/core@0.11.0

## 0.10.1

### Patch Changes

- 5c28336: Sites on Cloudflare Pages, Netlify and Vercel now have browsers keep files named by what's in them for a year (`Cache-Control: public, max-age=31536000, immutable`): the build's CSS and JavaScript in `/assets/` (or Next.js's `/_next/static/` on Cloudflare Pages and Netlify, since Vercel caches those itself), and the Google Fonts it copies into `/fonts/google/`. The media library's files, uploaded fonts included, aren't cached that long, since they keep their names when they're replaced, and nor is `/assets/` on a site that keeps a folder of that name in `public/`. Cloudflare Pages and Netlify sites get the rules on their next build; static sites on Vercel get them in new sites' `vercel.ts`, which older sites can copy from the starter.
- Updated dependencies [5c28336]
  - @goodfellow-cms/core@0.10.1

## 0.10.0

### Minor Changes

- cfa0a83: Setting up one-click sign-in no longer needs a developer.
  
  - **Sign in with GitHub:** the sign-in service is put online from the browser, with Cloudflare's Deploy to Cloudflare button. The deployed service's own setup page, at `/setup`, takes a Cloudflare API token once, made from a link that fills it in, with the sites' addresses. It saves its settings in Cloudflare and makes its two GitHub Apps with the owner, never keeping the token. Copies update themselves each week from create-goodfellow on npm, which now carries the service as `templates/sign-in/`.
  - **Naming the service:** Site Settings → Security has a **Sign in with GitHub** section. It checks the service is set up and publishes its address in the site's config.
  - **GitLab and Bitbucket:** the same section walks owners through GitLab's application form or Bitbucket's consumer form, with every value to copy. It then publishes the Application ID or the consumer's Key.
  - **Content repositories:** for sites whose content is kept in a repository of its own, `goodfellow sign-in service <address>`, `goodfellow sign-in client-id <id>` and `goodfellow sign-in remove` do the same, with `goodfellow-next sign-in` for Next.js sites.

### Patch Changes

- Updated dependencies [cfa0a83]
- Updated dependencies [93fdd74]
- Updated dependencies [cdc5103]
- Updated dependencies [86b7c5d]
- Updated dependencies [378dd68]
  - @goodfellow-cms/core@0.10.0

## 0.9.0

### Minor Changes

- 181d734: Netlify as a host, for sites on GitHub and GitLab: `create-goodfellow --host netlify` and the setup page write `netlify.toml` (which never builds drafts or plugins' tasks) and the nightly update and scheduled changes, which ask Netlify to rebuild through its build hook (`NETLIFY_BUILD_HOOK`). Builds on Netlify write header rules suited to it (`netlifySiteHeaders()`), an admin address works there with the guards alone, as on GitLab Pages, the Domain screen explains Netlify's domains, and the admin panel follows Netlify's deploys on GitHub.
- 0b22859: Pages can ask search engines not to follow their links or show their text, and choose a large or small picture when shared. Every page lets search engines show its pictures large, and link previews name the site, the page's language, the picture's description and size, and a dated item's date. Site Settings can ask AI companies' training crawlers to leave the site alone. Pages' full addresses (canonical links, the sitemap, feeds and the rest) now end with a slash, as most hosts serve the folders builds write, and so do links between pages, so following one needs no redirect; a site whose host serves them without one sets `trailingSlash: false` in its config, or Next.js's own. The docs say how to host a site anywhere, such as on AWS, Google Cloud or DigitalOcean, and the Domain screen explains connecting a domain on any host.

### Patch Changes

- d0a47cb: Packages' npm descriptions, and the Claude Desktop extension's name, say Goodfellow CMS, the official name, so they're easier to find.
- cb72911: New sites' `package.json` has npm overrides that move happy-dom, which Puck renders rich text with through `@tiptap/html`, to 21.0.4, which fixes GHSA-834v-8h66-3h79 and GHSA-c8p4-j97h-3vg8, so `npm audit` finds nothing in a new site. `goodfellow update` adds them to older sites, and replaces the copies of happy-dom their lockfile has.
- Updated dependencies [0177574]
- Updated dependencies [d345032]
- Updated dependencies [e7dd766]
- Updated dependencies [19d7812]
- Updated dependencies [58556ef]
- Updated dependencies [b4f074a]
- Updated dependencies [19d7812]
- Updated dependencies [19d7812]
- Updated dependencies [bff0a8a]
- Updated dependencies [d0a47cb]
- Updated dependencies [1004f6f]
- Updated dependencies [bd82b21]
- Updated dependencies [78f1f14]
- Updated dependencies [d345032]
- Updated dependencies [181d734]
- Updated dependencies [8dcf967]
- Updated dependencies [cf403e0]
- Updated dependencies [9c6cb6f]
- Updated dependencies [19d7812]
- Updated dependencies [19d7812]
- Updated dependencies [0b22859]
- Updated dependencies [19d7812]
- Updated dependencies [cb72911]
- Updated dependencies [dfd7ea3]
- Updated dependencies [01b7691]
- Updated dependencies [1023c64]
- Updated dependencies [78f1f14]
  - @goodfellow-cms/core@0.9.0

## 0.8.0

### Patch Changes

- 4e12d00: Publishing refuses, rather than retries on top, when GitHub or GitLab can't list every file someone else changed meanwhile, so a large change such as a WordPress import is never written over. `goodfellow preview` answers only this computer unless given `--network`. AI services' addresses must be `https://`, unless the service runs on this computer, and the assistant is told the site's own text is content, not instructions. Registry addresses are compared as they'd be fetched, so `..` can't leave a trusted registry. New sites ignore every `.env` file but `.env.example`.
- 1a25a31: Sites on Cloudflare Pages and Vercel send a Content Security Policy of `object-src 'none'; base-uri 'self'` with every page: no plugins (`<object>`, `<embed>`), and no `<base>` pointing the page's links at another site. Scripts, styles and frames stay unlimited, since custom code and embeds need them. A Vercel site from before this keeps its own `vercel.ts` until a developer copies the starter's.
- 4744a5f: Full-stack Next.js sites submit owners' changes to the site's code, such as adding blocks on the Blocks screen, for review by default, since their server runs that code with its token and keys; `goodfellowApi({ codeChanges: "publish" })` lets owners publish them. The sign-in service says the app isn't installed as soon as it's uninstalled, rather than that signing in isn't working. New sites' setup asks whether you have a domain, starts with an admin address where you do and the host can serve one, and otherwise recommends a sign-in page of its own; the Security and Code tabs say when editors' sign-in is within reach of the site's pages.
- 7be53b5: Sites on Cloudflare Pages and Vercel get safer headers: every file is sent with `X-Content-Type-Options: nosniff` and a referrer policy, the media library's SVGs open sandboxed, so they can never run as the site, and the admin panel can't be framed by another site and opens in a window the site's pages can't reach. Builds add the rules to `_headers` after the site's own; the starters' `vercel.ts` and `withGoodfellow()` give them to Vercel. A static site on Vercel from before this keeps its own `vercel.ts`: copy the starter's to get them.
- fcb4100: Full-stack Next.js sites (`withGoodfellow(config, { server: true })`) serve their Google Fonts themselves, as static exports do. `next build` copies them into `public/fonts/google/` before it renders any page, so pages rendered while it builds and while the site runs both point at the copies, and visitors' browsers never ask Google for them. Where Google can't be reached while building, the build says so and pages load the fonts from Google. New sites' `.gitignore` leaves out `public/fonts/google/`.
- Updated dependencies [a341e5f]
- Updated dependencies [8d9d46c]
- Updated dependencies [d21884a]
- Updated dependencies [2e22322]
- Updated dependencies [9ccc5bb]
- Updated dependencies [293bbf0]
- Updated dependencies [46cf9d9]
- Updated dependencies [368f04e]
- Updated dependencies [b9f619e]
- Updated dependencies [65239e6]
- Updated dependencies [b072536]
- Updated dependencies [141a23d]
- Updated dependencies [ecfbab6]
- Updated dependencies [8622adc]
- Updated dependencies [90e3369]
- Updated dependencies [7a9a116]
- Updated dependencies [5869562]
- Updated dependencies [5113b06]
- Updated dependencies [4e12d00]
- Updated dependencies [1a25a31]
- Updated dependencies [e558acd]
- Updated dependencies [4744a5f]
- Updated dependencies [9731fc0]
- Updated dependencies [86ad949]
- Updated dependencies [7be53b5]
- Updated dependencies [fcb4100]
- Updated dependencies [51a992a]
- Updated dependencies [a10f9ae]
- Updated dependencies [5e9a95b]
- Updated dependencies [1335733]
  - @goodfellow-cms/core@0.8.0

## 0.7.0

### Patch Changes

- db58e5d: `goodfellow blocks add <item>` (and `goodfellow-next blocks add`) installs any shadcn registry item with shadcn's own CLI and makes a block of its component. Its fields come from the component's props, read with TypeScript 7, and its defaults from the component's code. The command then typechecks and renders the block, and lists what it couldn't do. With `--registry <folder>`, it writes the block into a block registry instead. The new `@goodfellow-cms/core/shadcn` entry does the work.
  
  New sites' `components.json` says `"rsc": true`, since with `false` shadcn drops `"use client"` from what it installs, and interactive components never run in the browser. The command fixes older sites' when it runs.
- Updated dependencies [c6afe19]
- Updated dependencies [a8e3581]
- Updated dependencies [48366cf]
- Updated dependencies [8f7fa14]
- Updated dependencies [4f79454]
- Updated dependencies [3bb8c96]
- Updated dependencies [cedcb3a]
- Updated dependencies [42cf54b]
- Updated dependencies [45a692b]
- Updated dependencies [45a692b]
- Updated dependencies [db58e5d]
- Updated dependencies [a52b217]
- Updated dependencies [dd3da3e]
  - @goodfellow-cms/core@0.7.0

## 0.6.0

### Minor Changes

- 1b9781e: Sites stored on Bitbucket Cloud, with `@goodfellow-cms/bitbucket`: sign-in with a repository access token, an Atlassian API token or Bitbucket's own sign-in, publishing as one commit that fails when someone else has published since, version history, drafts and pull requests, editors from the workspace, failed rebuilds explained, the nightly update, scheduled changes that go live at their time (each with a one-off Pipelines schedule) and plugins' tasks through Bitbucket Pipelines, and content in a repository of its own, with Vercel putting the site online. `create-goodfellow --bitbucket` creates such sites, with `--content` too, `goodfellow due` and `goodfellow-next due` take `--output`, and the token broker, the Claude extension, the Claude connector service and the admin panel know Bitbucket too.
- f591bc0: Plugins can keep a site's media in a storage service in place of `public/media/`, as S3 storage (`goodfellow-plugin-s3`, in a repository of its own) does. A plugin with `mediaStorage` takes the Media screen's uploads, larger ones too, and `content/media-storage.json` lists the files it keeps by their `/media/` addresses, which builds, `goodfellow dev` and Next.js show from the storage's public address, so pages don't change. The Media screen moves the site's own files there and back.
  
  Plugins can also run tasks in the site's CI, with secrets the admin panel never holds: an admin module calls `api.task(id, input)`, and the starters' new `.github/workflows/plugin-task.yml`, or the `plugin-task` job in `.gitlab-ci.yml`, runs `goodfellow task` (`goodfellow-next task`) with only the secrets the plugin declared, sealing the answer to a key only that admin panel holds. It takes about a minute. `goodfellow dev` and `next dev` run tasks on the computer, and full-stack sites pass them through their server. Sites made earlier copy the starter's `plugin-task.yml`, or the `plugin-task` job and the `pages` job's new rule, to run tasks.
  
  Plugins' screens fill the screen as the admin panel's own do, drawing their own heading in a frame as tall as what they draw. `api.secretsHelp()` tells a plugin how the site's owner adds its secrets for this site, in steps for GitHub, GitLab, the development servers' `.env.local` or a full-stack site's server, and a site's config can give a plugin `options`.
- 4c909ac: Install plugins from the admin panel. Site Settings → Plugins finds `goodfellow-plugin` packages on npm, offers releases at least three days old that say they work with the site's Goodfellow release, and shows what each asks to do (its `goodfellow-plugin.json`) and what its packages' code could do: network requests, other programs, code made from text, native code and install scripts. Installing adds the package to `package.json` at an exact release and records what was approved in `plugins/installed/`, whose `index.ts` sites' configs import as `installedPlugins`; a plugin asking for more than that stops the site from loading. It's offered at a checked admin address or with a token broker, whose own dialog names the plugin and what it asks to do; full-stack sites submit it for review. The starters' workflows, and Cloudflare Pages' generated ones, write `package-lock.json` with `npm install --package-lock-only --ignore-scripts`, running none of the new code, and build the site with it. The Updates screen warns about releases outside an installed plugin's range, and `create-goodfellow --plugin` installs plugins in new sites. Sites made earlier need the starter's `deploy.yml` or `.gitlab-ci.yml` before the Plugins screen installs anything.

### Patch Changes

- Updated dependencies [1b9781e]
- Updated dependencies [3436a92]
- Updated dependencies [2f6c59e]
- Updated dependencies [f591bc0]
- Updated dependencies [6bf08ae]
- Updated dependencies [b803050]
- Updated dependencies [4c909ac]
- Updated dependencies [11a429f]
- Updated dependencies [be7bbec]
- Updated dependencies [b9b0434]
  - @goodfellow-cms/core@0.6.0

## 0.5.0

### Minor Changes

- 043358b: Add a token broker from the admin panel: Site Settings' Security tab makes the broker's repository from Goodfellow's released page, with a token that can create repositories, and puts it online with GitHub Pages (at a domain of its own) or GitLab Pages (at the project's unique domain), or leaves it ready for Cloudflare Pages or Vercel. `goodfellow broker add`, `use` and `remove` do the same from a computer. `create-goodfellow` (`--admin`, `--broker`, `--broker-domain`) and the setup page offer an admin address or a sign-in page of its own for new sites. The docs have a new Security page.
- 938e468: An address of its own for the admin panel, such as `admin.example.org`, so the site's pages can't reach what it keeps. Site Settings' Domain screen sets it on GitLab Pages, Cloudflare Pages and Vercel, writing the config's new `admin` line: `goodfellow build` and `goodfellow-next finish` then start every page with a script that sends it to the Site address when it's opened at the admin address, fail if a page can't start with it, and write Cloudflare Pages' header rules, while the starters' `vercel.ts` and `withGoodfellow()` give Vercel's. Once the admin panel has checked the address from there, it opens only there and refuses to be shown in a frame. The sign-in worker gives tokens to the admin address too. The Blocks screen offers blocks from the config's `registries`, and shadcn/ui's own, only at a checked admin address and in `goodfellow dev` and `next dev`. GitLab's backend can publish files outside the editable folders, such as the config.
- e819602: Cloudflare Pages as a host. `create-goodfellow --host cloudflare-pages` and the setup page give a site a nightly update and rebuild, and the checks for scheduled changes, on GitHub Actions or GitLab CI, which ask Cloudflare to rebuild through the project's deploy hook (`CLOUDFLARE_DEPLOY_HOOK`). The admin panel shows when Cloudflare has built the site, from its check runs and commit statuses, and GitHub token links ask for Commit statuses. `goodfellow build` and `goodfellow-next finish` write `_redirects`, so Cloudflare sends the site's redirects itself. The Domain screen explains connecting a domain in Cloudflare, and the media library notes Cloudflare's terms for videos.
- ba80f97: Sites whose content is kept in a repository of their own can have an admin address. The Domain screen connects it and shows what a developer runs: `goodfellow admin add` names it in the code's `goodfellow.config.tsx`, and `goodfellow admin check` checks it from a computer, as the Domain screen does from the address, then marks it checked (`goodfellow-next admin` for Next.js sites, which also get `goodfellow-next broker use` and `remove`). Where Vercel builds the site from the content repository, the address's header rules are written into its `vercel.ts`. `create-goodfellow --admin` and the setup page offer an admin address with a content repository too.
- e62801d: Drafts in the admin panel. The editors' **Add to draft**, beside **Publish**, keeps a change on a draft branch instead of publishing it, and while a draft is open every Publish adds to it. A bar on every screen shows the draft, with **Publish all**, which runs the site checks over everything in it and publishes it in one change with one rebuild, **Submit for review**, **Throw away** and **Back to the live site**. Drafts stay when the tab closes, other editors see them, and ones started from Claude can be finished there. Full-stack sites, demos and the development servers keep the draft in the browser instead (`keptDrafts()`). Drafts can be listed (`SiteDrafts.list()`), list the files they changed (`Draft.paths()`), and start at a given revision (`create(name, { from })`). The starters' `vercel.ts` turns off Vercel's previews of draft branches; existing sites on Vercel can add its `git: { deploymentEnabled: { "goodfellow-draft-*": false } }` line, and sites on Cloudflare Pages can set preview branches to None.
- 9b96dd3: The editor's sandbox. The admin panel's page, which signs in and publishes, no longer loads the site's config or any block's code: Puck, the config and every block run in frames sandboxed without `allow-same-origin`, which talk to the page through one message port, so blocks can't reach editors' tokens or AI keys. The page draws the editor's header, Undo and Redo, preview widths, Publish and the AI panel outside the frame; the Settings, Version history and Site history previews, the pages rendered to check a publish and the preview page for screenshots are frames too. The site's CSS is kept to the editor's canvas, with its width media queries as container queries, so the phone and tablet buttons show the site at those widths. The frames' Content Security Policy lets them fetch nothing and run only the site's own scripts, which first remove WebRTC.
  
  `Admin` takes `site` (`adminSite()` from `@goodfellow-cms/react`) and `frames` in place of `config`; `GitHost.source` lets the admin panel make the site's git host again. `goodfellow build` writes the frames' page at `admin/editor/`. Next.js sites get `app/admin/editor/page.tsx` (`GoodfellowEditor` from `@goodfellow-cms/next/editor`), their `app/admin/page.tsx` becomes a server component passing `site.admin()` to `GoodfellowAdmin`, and `goodfellow-next finish` writes the editor page's policy. An `app/admin/page.tsx` that still passes `config` loads every block's code itself, so the admin panel only says how to update it there and never signs in; `goodfellow-next update` replaces it with the starter's, and adds the editor page, wherever nobody has changed it, on its first run after this release. Every frame is sandboxed with `allow-scripts` alone, in `goodfellow dev` and `next dev` too: they bundle the frames as builds do, rebuild them as the site's code changes and reload the frames, leaving the admin panel's page as it is. `@goodfellow-cms/next` depends on Rolldown for that, loaded only in `next dev`.
- 78d29e5: Import a WordPress site's pages, posts, categories, tags, menus and media, from its export file or its address: in Site Settings → WordPress, with `goodfellow import wordpress` and `goodfellow-next import wordpress`, or when creating a site with `create-goodfellow --wordpress`. WordPress's blocks become Goodfellow's built-in blocks, posts become a collection of Markdown items, and old addresses send visitors on to the new ones.
- 200f868: Safer builds on GitHub: every job in the starters' workflows, and in the ones new sites get, has only the permissions it needs. The jobs that run the site's code can only read the repository and keep no credentials in it, and the nightly update builds the site before a separate job, which runs none of its code, publishes it (`goodfellow update --commit`). Sites' `.npmrc` turns off packages' install scripts. The admin panel's page has a Content Security Policy that keeps its frames on the editor's pages. Existing sites can copy the starter's `.github/workflows/` and `.npmrc` to get the same.
- 74bb2ad: Scheduled publishing: pages and collection items can be shown from a time and hidden after one (`showFrom` and `hideAfter` in their files, in the site's time zone), which builds, `goodfellow dev` and Next.js apply, leaving menus' links to them out until they're shown. The admin panel schedules pages from the Pages screen and items in their editor, lists what's coming up, and warns that scheduled content can be read early on a public repository. On GitLab it adds a pipeline schedule at each time, so changes go live then; the starters' new `.github/workflows/scheduled.yml` checks each hour with the new `goodfellow due` command and builds the site only when something has come due. Letting editors publish on GitLab now lets Developers merge too, which adding those schedules needs.
- f9a405e: The token broker: a sign-in page on an address of its own, released as `@goodfellow-cms/broker`, which keeps editors' GitHub or GitLab sign-in and AI keys, shows the admin panel in a frame and makes every call to the git host and AI services for it, so nothing on the site's address can read them. It asks the editor in its own part of the page before publishing the site's code, custom code or a new Site address, installing a release or giving someone access, never changes workflows, and asks for owner tokens itself. The config's new `broker` line, which Site Settings' Security tab sets, makes the admin panel open only inside the broker, which the sign-in worker then gives tokens to alone. With a broker, the Blocks screen offers the config's other registries too. The admin address's guard and header rules let the broker frame the admin panel.

### Patch Changes

- 93c5b2c: Goodfellow needs Node.js 22.23.4, 24.22.1 or 26.12.1 or later. Earlier versions decompress Brotli unsafely (CVE-2026-111497, "Node2Shell"). Builds read other sites, such as Calendar blocks' feeds, so a feed's server could run code on the computer building the site. New sites' GitHub workflows (`deploy.yml`, `scheduled.yml`) set up Node with `check-latest: true`, so they always get the newest Node 22 instead of an older copy on GitHub's runner. To do the same on an existing site, add `check-latest: true` under `node-version: 22` in each `actions/setup-node` step of its `.github/workflows/` files. GitLab's `node:22` image already has the fix. On Cloudflare Pages and Vercel, check the Node.js version in the project's build settings.
- 2901de0: A publish made while a GitLab Pages site is still building now cancels that build and builds both, so publishing several pages one after another mostly costs one build: the starters' and the content repository's GitLab Pages jobs are `interruptible`. The admin panel no longer reports a build that a newer publish cancelled or replaced as failed, on GitLab or GitHub: it follows the newer build instead.
  
  Existing sites on GitLab Pages can add `interruptible: true` to the `pages` job in their `.gitlab-ci.yml` to get the same.
- Updated dependencies [043358b]
- Updated dependencies [938e468]
- Updated dependencies [e819602]
- Updated dependencies [ba80f97]
- Updated dependencies [e62801d]
- Updated dependencies [38dcc3a]
- Updated dependencies [9b96dd3]
- Updated dependencies [1590ea2]
- Updated dependencies [78d29e5]
- Updated dependencies [11d4f6a]
- Updated dependencies [564d1dc]
- Updated dependencies [93c5b2c]
- Updated dependencies [0b4972a]
- Updated dependencies [2901de0]
- Updated dependencies [8ac5d0e]
- Updated dependencies [200f868]
- Updated dependencies [74bb2ad]
- Updated dependencies [91b9a4c]
- Updated dependencies [fd00d26]
- Updated dependencies [22ab254]
- Updated dependencies [884a0be]
- Updated dependencies [31217e1]
- Updated dependencies [f9a405e]
- Updated dependencies [e1e236d]
  - @goodfellow-cms/core@0.5.0

## 0.4.0

### Minor Changes

- 72607c8: A site's content can be kept in a repository of its own (roadmap step 25), so editors' sign-in, publishing and a full-stack site's server can change the content but never the code.
  
  - `github({ repo, contentOnly: true })` and `gitlab({ project, contentOnly: true })` point the admin panel at a repository that holds only `content/` and `public/media/`. Backends refuse to write anything else (`CodeChangeError`), and so does a full-stack site's API. The admin panel has no Blocks screen there, since adding a block changes the code, and its Updates screen says updates run where the code is.
  - `goodfellow content link` and `goodfellow-next content link` link `content/` and `public/media/` to the content repository in `content-repository/`, so `goodfellow dev` and `next dev` read and save its files; `content copy` copies them instead, as builds do. The dev servers and builds say what to run when the content hasn't been put in place.
  - `npm create goodfellow` asks where the content should be kept, or takes `--content your-name/your-site-content` and, on Vercel, `--build content|code`. It makes both repositories, with setup files for each: GitHub Pages and GitLab Pages build the site from the content repository, which checks out the code, while the code's repository runs the nightly update and asks for a rebuild after each change to the code; Vercel builds from either.
  - The Next.js starter's GitHub Pages and GitLab Pages setups now build with `npm run build`, so they run `goodfellow-next finish out` too, which writes the search index, calendar files and redirect pages.
- 1441ecd: `create-goodfellow` asks its questions with menus you move through with the arrow keys and choose from with Enter, as `create-next-app` does, in place of typing a number. Where its output isn't a terminal, it still numbers the choices.

### Patch Changes

- Updated dependencies [6328aff]
- Updated dependencies [72607c8]
- Updated dependencies [4caf245]
  - @goodfellow-cms/core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [6532990]
- Updated dependencies [ace4b9c]
- Updated dependencies [7e618c6]
- Updated dependencies [2264969]
- Updated dependencies [4d70cd8]
  - @goodfellow-cms/core@0.3.0

## 0.2.0

### Minor Changes

- ed49c5e: Creating a site from a template is worked out by `planSite()` in `@goodfellow-cms/core`, which needs no disk, so the documentation site's setup page and `create-goodfellow` make the same sites. The templates, hosts and block choices, and the helpers `create-goodfellow` exported, are in `@goodfellow-cms/core` too; `create-goodfellow` still exports them, and its `installRecommendedBlocks()` is replaced by core's, which works on a site's files rather than a folder.
- 30c5903: Redirects: the page at an old address now says where it's sending visitors, with a link named after the page, in words the Redirects tab can change, and replaces itself in the browser's history, so Back no longer needs pressing twice. On Vercel, Vercel sends the redirects itself: new sites have a `vercel.ts` in place of `vercel.json` that reads them, and Next.js sites get them from `withGoodfellow()`. Redirects from addresses that pages have are left out, so pages still win.

### Patch Changes

- bfecb3a: `create-goodfellow` runs `npm install`, then makes the new site a git repository on the branch `main`, which the deploy setups build from, with everything, `package-lock.json` included, in its first commit, and `origin` set when it's given the site's GitHub repository or GitLab project. If git doesn't know your name and email yet, it says how to tell it and commit. `--no-install` and `--no-git` leave these out, and no repository is made inside another git repository or without git installed.
- 699e0dd: Goodfellow's repository moved to the `goodfellow-cms` organization on GitHub. Package READMEs and repository links, and the admin panel's link to release notes, now point to https://github.com/goodfellow-cms/goodfellow-cms and the documentation at https://goodfellow-cms.github.io/goodfellow-cms/.
  
  The starters' READMEs link to the documentation instead of sections of Goodfellow's README, which is now shorter.
- Updated dependencies [f776202]
- Updated dependencies [caa6d55]
- Updated dependencies [2c07c71]
- Updated dependencies [c8a935e]
- Updated dependencies [0e97dd2]
- Updated dependencies [03dc28f]
- Updated dependencies [4b44513]
- Updated dependencies [b61d3f2]
- Updated dependencies [699e0dd]
- Updated dependencies [b55c95c]
- Updated dependencies [ed49c5e]
- Updated dependencies [30c5903]
- Updated dependencies [8ea3680]
- Updated dependencies [66d7d1c]
- Updated dependencies [a210b23]
- Updated dependencies [8176568]
- Updated dependencies [d09a681]
- Updated dependencies [7785ef5]
- Updated dependencies [8f9eff2]
  - @goodfellow-cms/core@0.2.0

## 0.1.0

### Minor Changes

- fd6f851: Blocks from block registries. The admin panel has a **Blocks** screen that adds blocks built with shadcn/ui to the editor, and removes them, with no developer: adding one publishes its code into the site's `blocks/installed/` and the shadcn components it uses into `components/ui/`, in one commit, and the editor offers it once the site has been rebuilt. Removing a block is refused while content uses it, and keeps files someone has changed.
  
  `@goodfellow-cms/registry` is Goodfellow's registry, with nine blocks: Hero, Cards, Call to action, Testimonials, Notice, Pricing table, FAQ, Tabs and Image carousel. Its README documents the format for registries of blocks built with other libraries, which a site offers once its config lists them in `registries`.
  
  `create-goodfellow` starts new sites with the recommended blocks, or with `--blocks built-in` the built-in blocks only. `@goodfellow-cms/core` plans installs and removals (`planInstall()`, `planRemove()`), and its stores and the GitLab backend read and write the folders installed blocks use. `goodfellow dev` and `next dev` serve the site's copy of the registry, and `goodfellow` resolves `@/` imports from the site's root, as shadcn code expects. `@goodfellow-cms/react`'s theme adds the colors shadcn components use, such as `card` and `destructive`.
- de03c18: Add `@goodfellow-cms/next`, which puts a Goodfellow site in a Next.js app, exported as static files. Pages render as Server Components; blocks' links to the site's pages use `next/link` and images `next/image`, sites can be served from a subfolder (`basePath` or `GOODFELLOW_BASE`), and blocks can render Client Components with any hooks. In `next dev` the admin panel saves to the files on disk. `create-goodfellow` can start from a Next.js version of the starter (`--template next`).
  
  `@goodfellow-cms/react` gains a Server Components version (picked through the `react-server` condition), `preparePage()`, and `SiteLink` and `SiteImage`, which blocks use for links and images so they follow the site's base path and the renderer's components. The built-in blocks use them. `@goodfellow-cms/core` gains `withBase()`, `applyBasePath()` and `imageSize()`, and `@goodfellow-cms/core/node` reading sites from disk, image sizes, the local file store and the development API.
- 8c69eb5: Add `create-goodfellow`, which creates a new site from the starter or the parish example (`npm create goodfellow@latest my-site`), and can set up where the site is stored and hosted. Sites can now keep their contact details (address, phone and email) in Site settings, shown wherever the new Contact details block is placed. A collection's link fields can choose an uploaded file, such as a PDF.

### Patch Changes

- 4ca2dc1: Every package has a README, keywords and links to its documentation, repository and issues, for its page on npm. All the packages are released together with the same version.
- d91eea1: The packages are published under the `@goodfellow-cms` scope on npm, such as `@goodfellow-cms/core` and `@goodfellow-cms/react`, since `@goodfellow` was taken. `goodfellow` and `create-goodfellow` keep their names, and the block registry's name in `components.json` and refs such as `@goodfellow/shadcn-faq` stays `@goodfellow`.
- df8bdd0: Sites created with `create-goodfellow` leave out their README's note about working inside the Goodfellow repository.
- Updated dependencies [1414af7]
- Updated dependencies [fd6f851]
- Updated dependencies [b4b80a6]
- Updated dependencies [5492e22]
- Updated dependencies [2af75b7]
- Updated dependencies [ce5faee]
- Updated dependencies [88ac239]
- Updated dependencies [652b180]
- Updated dependencies [1bfecf7]
- Updated dependencies [405de70]
- Updated dependencies [809001e]
- Updated dependencies [ece9ba5]
- Updated dependencies [536f2a8]
- Updated dependencies [de03c18]
- Updated dependencies [4ca2dc1]
- Updated dependencies [d91eea1]
- Updated dependencies [8c69eb5]
- Updated dependencies [cff2c58]
  - @goodfellow-cms/core@0.1.0

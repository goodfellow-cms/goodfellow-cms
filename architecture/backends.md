# Git Backends and Hosting

Detailed reference for git backends, hosting, and Goodfellow Cloud. See
[packages/core/AGENTS.md](../packages/core/AGENTS.md) for the `GitBackend` contract and
[packages/bitbucket/AGENTS.md](../packages/bitbucket/AGENTS.md) for Bitbucket-specific details.

## Backends

- **Reads are pinned:** a backend's reads see the revision its last `revision()` call returned, so loading the site is
  consistent even if someone publishes meanwhile. `latestRevision()` gives the branch's newest commit without moving it.
  Trees and blobs are cached by id, since they never change.
- **Saving:** the admin panel publishes through `writeChanges()` from `@goodfellow-cms/core`, and only the Domain screen
  writes outside the editable folders (the config's `admin` line), which GitLab's `write()` checks for with the files
  API, since its cached trees cover only the editable folders. It retries on top of other people's commits when they
  only touched other files, and throws `ConflictError` when they touched the same ones, or when the host can't list
  everything that changed (`changedPaths()` throws past GitHub's 300 files and GitLab's 1,000, rather than give a list
  missing some). Backends must throw `ConflictError` when the branch has moved (GitHub: `expectedHeadOid`; GitLab: a
  branch check plus each file's `last_commit_id`, and a revert of the commit where its parent isn't `expectedRevision`
  or can't be read, as when someone else's commit lands between the check and the commit, which leaves the commit and
  its revert, made by the token's account, in the history, and the commit on the branch for that moment, which can start
  a deploy; Bitbucket: `parents`). Where GitLab won't revert it, the save throws `PartlyPublishedError` with the
  commit's `revision`, and the full-stack API calls `onPublish` for it; where GitLab reverts it but its answer is lost,
  the same happens, which is accepted since it takes both at once and the site's history shows the revert.
- **Creating sites:** `SetupHost` and `SetupAccount` in `@goodfellow-cms/core` (`setup-host.ts`), implemented by
  `githubSetup()` and `gitlabSetup()`, create a site's repository on `main` with every file in one first commit, and
  turn on Pages. Their sign-in keeps tokens in memory only, since they're needed once. Problems they can name throw
  `SetupError`, and ones that don't stop the site being created come back as `warnings`.
- **Version history:** a backend's `history()` lists the commits that changed a file, newest first, up to the revision
  reads are pinned to, and `readAt()` reads a file at one. The Version history screen (`versions-screen.tsx`) loads a
  version with `contentWithVersion()` from `versions.ts`, which loads the whole site with that one file put back, so a
  version is checked as loading the site would check it, and restores it with the usual change helpers
  (`restoreChange()`), in canonical form. Versions that use blocks the site no longer has (`unknownBlocks()`) aren't
  restored. The fakes' commits record who made them and when (`FakeRepo.history()`, which lists a folder's commits too).
- **The whole site's history:** `history()` of a folder lists the publishes that changed anything in it, and
  `filesAt(revision)` (`RevisionFiles`) reads the site's files as they were at a revision, sharing the backend's caches.
  Site Settings' Site history tab (`site-history-screen.tsx`) lists `siteHistory()` (`content/site-history.ts` in core:
  `content/` and `public/media/` merged by date, a page at a time), loads the site at a publish with
  `loadSiteContent(filesAt(…))`, and finds what has changed since with `siteChangesSince()`, which compares content
  files' text, since hosts list at most a few hundred changed files, and media by the files each has and the host's
  `changedPaths()`. `describeSiteChanges()` names them as pages, items, and settings, and `siteRestoreChanges()` puts
  them back in one publish, leaving `content/updates.json` alone (`isRestoredPath()`), since going back to an older list
  of releases to skip could install one again. Previews show the media as it was through `PreviewFrame`'s `media`
  (`createMediaPreviews(filesAt(…))`).
- **Download a copy:** the Site history tab's `DownloadCopy` zips the site as the admin panel loaded it (`listFiles()`
  and `readBytes()`, so a draft that's open is included, and demos and the local backend work too) with
  `site-download.ts` (no React or DOM): `downloadPaths()` (`DOWNLOAD_FOLDERS`, `content/` and `public/media/`, and
  `DOWNLOAD_RECORDS`, the installed blocks' and plugins' records, never code), `siteArchive()` (fflate's streaming
  `Zip`, loaded only then, already-compressed files stored as they are), `siteCopyArchive()` (with
  `goodfellow-transfer.json`, so another Goodfellow site can import it, see Moving content between Goodfellow sites) and
  `downloadName()` (`transferName()`, `<site>-<YYYY-MM-DD>.zip`). Media a storage plugin keeps isn't in it.
- **Editors:** a backend's optional `editors` (`SiteEditors` in `@goodfellow-cms/core`'s `editors.ts`) lists, invites,
  changes, and removes the people who edit the site, as owners, editors, or viewers. Hosts whose sign-in can't do that,
  or change Pages settings, offer `ownerAccess`: a second sign-in (`startRedirect`, through the sign-in worker's owners'
  app, with `problem` saying why the last one didn't work) or token, kept in memory only, never stored, and forgotten on
  sign-out, which the admin panel asks for with `OwnerTokenForm` (`owner-token.tsx`) on the Editors and Domain screens.
  GitLab's `letEditorsPublish()` protects the main branch again with Developers allowed to push, since its free plan
  can't change an existing protection. Problems the screen can explain throw `EditorsError`.
- **Failed rebuilds:** a failed `DeployStatus` carries a `BuildProblem` (`build-problems.ts`): the step that failed
  (`buildStepFor()` names steps from what they run) and, where `goodfellow build` said, its `BuildCause`, a content file
  or code. `goodfellow build` prints the cause on a line of its own (`formatBuildCause()`, its JSON with each `#`
  escaped so no `##[` reaches the log, plus a GitHub Actions annotation, whose message gets `oneLine()`'s `## [` and
  whose file stays as it is), which the GitLab backend finds in the failed job's log (`findBuildCause()`); fine-grained
  GitHub tokens can't read logs or annotations, so the GitHub backend reads the workflow run's failed step, which also
  tells it a build failed before any deployment existed. The admin panel explains it with `BuildProblemButton`
  (`build-problem.tsx`), and checks whether the publish changed the site's code with `changedPaths()`. A cancelled build
  isn't a failure where the branch has moved on: the starters' GitLab Pages jobs are `interruptible`, so a newer publish
  cancels a running build, and so does the GitHub Pages workflows' `build` job (`GITHUB_BUILD_CONCURRENCY`), whose
  `deploy` is never stopped, so `deployStatus()` reports the branch head's build, which includes the commit (the fakes'
  `cancelBuild()`). On GitHub only a push's build cancels another, since a run cancelled for the branch's newest commit
  would look failed; the others queue (`queue: max`, without which a waiting job is cancelled by the next one). Every
  build checks out the branch rather than its run's commit, since a nightly run that started before a publish can build
  after it.
- **Sites uploaded to another host from GitHub Actions:** their workflow makes no deployment, so `deployStatus()` says
  live once the run of the workflow that deploys (its file or name says `deploy`, `runNames()`) has worked for the
  branch's newest commit, unless the commit before has a deployment, or Cloudflare or Netlify built it: this one's is
  coming then. Other workflows that worked, and runs that ran nothing, count as no run. A run that worked for a commit
  that's no longer the newest is never taken as live, since the starters' leaves deploying to a newer publish's that
  way. The admin panel asks through `followDeploy()` (`packages/admin/src/follow-deploy.ts`), which gives up after
  `DEPLOY_CHECK_LIMIT` with `unknown`.
- **Cloudflare's and Netlify's builds:** Cloudflare Pages, Workers Builds (a check run named `Workers Builds: <name>`
  from the same app, posted only once it's done), and Netlify build every push themselves and report to the git host, so
  `deployStatus()` reads that: GitHub's check runs of Cloudflare's app, or commit statuses (`HOST_BUILDS`, which takes
  Netlify's deploy statuses, `netlify/<site>/deploy…`, and never its other checks, which finish first; its GitHub App
  also creates deployments, read first), which fine-grained tokens can read where check runs need a GitHub App's Checks
  permission (the token links ask for `statuses`); GitLab's commit statuses, leaving out the `update` and `rebuild` jobs
  (`builds()`). A commit with nothing yet counts as building if Cloudflare reported on its parent, since it reports a
  little late. The fakes simulate it: `fakeGitHub({ cloudflare, netlify, checkRunsForbidden })` with `failCloudflare()`
  (`cloudflare.workers` for Workers Builds' check run), and `fakeGitLab({ deployJob, external })`.
- **Updates:** `update()` in `@goodfellow-cms/core/node` (`node-update.ts`), run by `goodfellow update` and
  `goodfellow-next update`, picks a release with `chooseUpdate()` (`updates.ts`: `fixes` is the newest with the same
  major and minor version, leaving out `content/updates.json`'s `skip` list; `automatic`, which the nightly runs pass,
  does nothing when its `automatic` is off, takes only `agedReleases()`, at least `UPDATE_AGE_DAYS` old and not
  deprecated, as `goodfellow nightly` does too, and installs only where every Goodfellow package it installs, those the
  site names and the ones their releases depend on (`goodfellowPackagesAt()`, stopping where npm can't say), has
  provenance that verifies as built by `GOODFELLOW_RELEASE_SOURCE` (`verifiedSource()`, else `UpdateResult.step`
  `provenance`), and checks the Goodfellow packages `package-lock.json` names once npm has installed them with
  `--ignore-scripts`, before the build (`lockedGoodfellowPackages()`, `unverifiedInstalls()`: from npm's registry, with
  the `integrity` `verifiedSource()` checked the provenance against), putting everything back where one doesn't; an
  older release goes back, and adds the release it left to `skip` in the same commit), updates Goodfellow's packages and
  the Puck version that release uses, with `blocks` (`--blocks`) updates Goodfellow registry blocks with `planUpdate()`
  (which replaces or removes only files whose hash still matches the record, and lists the rest as `kept`), never by
  default, since `publish-update` takes no code, installs with `--before` a day after npm's `time` for the release
  (`installedBefore()`), builds, and puts every file back if either fails; with `--publish` it commits and pushes, and
  with `--commit` it only commits (setting the step's `commit` output on GitHub Actions). It also brings the site's own
  files that releases change up to date (`siteFiles`, `SiteFile`, `siteFileChanges()`): each only where its text is
  exactly what an earlier release wrote, on every run, even when Goodfellow already is up to date (the updating run is
  the old release's code, which doesn't know the new files), and back to the earlier text when going back before its
  `since`; `goodfellow-next update` passes `NEXT_SITE_FILES` (`site-files.ts`, which a test keeps the same as
  `templates/next`). It prints its `UpdateResult` on a line of its own (`formatUpdateResult()`). The starters'
  `deploy.yml` runs it with `--commit` in an `update` job on schedules and when dispatched with an `update` input, with
  a token that can only read, and a `publish-update` job (`PUBLISH_UPDATE_JOB`) that runs none of the site's code pushes
  the commit it made, as a patch, once `UPDATE_CHECK` finds it changes only `UPDATE_FILES`' plain files (never blocks'
  or any other code, which the update job could have written), in `package.json` only Goodfellow's, Puck's, and
  Next.js's versions and overrides, as plain versions, in `package-lock.json`, which npm must read by its `packages`
  (`lockfileVersion` 2 or later), only entries whose tarball is `UPDATE_REGISTRY`'s own for their name and version, an
  address the lockfile had before for the same package, or none, which npm fetches from the registry `.npmrc` names,
  and that install the
  package their path names, or an alias the lockfile already had (a release bringing a new alias needs a developer to
  run the update), and `RELEASED_SITE_FILES` only to a text the lockfile's release of `@goodfellow-cms/next`, installed
  as itself, lists in its `SITE_FILES_RECORD` (`dist/site-files.json`, `siteFilesRecord()`, which its build writes,
  listing only the text that release writes, so no file goes back to an earlier release's text, such as the admin page
  from before its sandbox), read from its tarball on npm at the address its own name gives and checked against the
  lockfile's integrity (a site file a release adds needs adding to `UPDATE_FILES` and `RELEASED_SITE_FILES`, which a
  test checks for `NEXT_SITE_FILES`), and in `content/updates.json` only what `update()` writes there (`automatic` as it
  was, its `version` as it was or `CURRENT_VERSION.updates`, each of the kind its schema reads where given, and `skip`
  gaining only the release `package.json` went back from and losing only the one it went to), and then writes
  `package-lock.json` itself and checks again (`UPDATE_LOCKFILE`, `updateLockfileScript()`): npm starts from the
  lockfile before, less the entries the update's left out, and the checked `package.json`, with `--package-lock-only`,
  `--ignore-scripts` and a cache of its own, taking only what npm had a day after the new Goodfellow release came out
  (`RELEASE_AGE_DAYS` ago where none changed, and publishing nothing where npm doesn't say when it came out), so no
  package the update job put in the lockfile reaches the main branch, and it refuses where the lockfile before didn't
  list every package `package.json` named, in its root's entry and as an entry of its own (but a peer npm doesn't
  install, one marked optional or any where `.npmrc` sets `legacy-peer-deps`, which npm gives none), since npm would add
  those unchecked, until the lockfile job writes it again, as `LOCKFILE_CHECK` asks the same (and `lockfileMatches()`
  for `writeEarlyLockfile()`); and their `.gitlab-ci.yml` with `--commit` too, in a `prepare` job (`PREPARE_JOB`, core's
  `gitlab-publish.ts`: `gitlabPrepareJob()`, which also writes the lockfile, `gitlabLockfileScript()`, committing only,
  and stops once it has written one, running none of the site's code after, so the update waits for the next pipeline)
  on scheduled pipelines, with `GOODFELLOW_UPDATE`, and when `package.json` changes (`gitlabPublishRules()`), whose
  commits a `publish` job (`PUBLISH_JOB`, `gitlabPublishJob()`) that runs none of the site's code checks with
  `UPDATE_CHECK`, writes the lockfile as `publish-update` does (`updateLockfileScript({ writtenFirst: true })`, which
  keeps a lockfile the prepare job wrote for an unchanged `package.json` where `LOCKFILE_CHECK` failed before it, since
  the prepare job wrote that one and ran nothing after) and pushes over SSH with a deploy key (`DEPLOY_KEY_TITLE`),
  checking GitLab's host key against `KNOWN_HOSTS_VARIABLE` where the project has it, whose private half is
  `DEPLOY_KEY_VARIABLE`, masked, protected and scoped to `PUBLISH_ENVIRONMENT`, so only that job has it, running git and
  Node.js under `env -i`, with a home folder of its own and no git hooks (`core.hooksPath` through `GIT_CONFIG_COUNT`,
  so the lockfile's commit has none either, and the SSH command's paths quoted), from a fresh clone (`GIT_STRATEGY:
  clone`), so neither a pipeline's variables nor a folder another job used can change them, apart from
  `npm_config_legacy_peer_deps`, which it passes on so the lockfile is written and checked as the site's npm settings
  ask, and which can only leave peer dependencies out of the lockfile, and let its check accept that; the prepare job
  hands over files only (`PUBLISH_PATCH`, `BUILD_DECISION`), never a dotenv report, whose variables would reach the
  publish job. The pages job (`gitlabPagesJob()`) builds, writing the lockfile itself where the publish job couldn't
  publish it (`gitlabLockfileScript({ build: true })`), as builds did before, or publishes the live files again where
  nothing changed or the branch moved (`GITLAB_BRANCH_MOVED`), since the publish starts a pipeline of its own;
  `gitlabPagesPipelineJobs()` is all three as the starters have them, which a test checks. Cloudflare and Netlify sites
  run the same jobs (`gitlabHookDecision()`, `gitlabHookUnpublished()`, which calls the deploy hook from the publish job
  where nothing was published), as does a content repository's code project. A backend's optional `updates`
  (`SiteUpdates`) says whether the site's setup runs it, turns on what GitLab needs (`addPublishingKey()` in
  `@goodfellow-cms/gitlab`'s `updates.ts`: a new deploy key that may push to the main branch, protecting it for
  Developers where it wasn't, the variable, removing older keys and turning job token pushes off; or, for a
  `.gitlab-ci.yml` without `PUBLISH_MARK`, from before, job token pushes; and a nightly schedule, throwing
  `UpdatesError` `publishing` where GitLab won't let the key push, and `exposed`, before making a key, where another
  protected branch or tag lets in a lower role than the main branch does, or a person, group, or deploy key by name it
  doesn't, `refuseWeakerProtections()`), reads the last run (GitHub: the workflow's `update` and `publish-update` jobs
  and the site's version before and after; GitLab: the result line in the prepare job's log, or the pages or `update`
  job's in older pipelines) and starts it.
  `letEditorsPublish()` keeps the key's place in the branch's protection. The Updates screen is `updates-screen.tsx`; it
  publishes `content/updates.json` (`parseUpdateSettings()` and `updateSettingsFile()`) with
  `updateSettingsFileChange()`, and offers to go back to the newest older release in `package.json`'s history.
- **Custom domains:** a backend's optional `pages` (`PagesDomains` in `@goodfellow-cms/core`'s `domains.ts`) is its
  host's own Pages: where it publishes the site, connecting a domain (which returns the DNS records to add), the host's
  checks and HTTPS, and removing it. Hosts' Pages addresses and record formats live in the backend packages
  (`pages.ts`). The admin panel's Domain screen (`domain-screen.tsx`) checks records with `checkRecords()` and
  `domainZone()`, which ask Google Public DNS's JSON API since it answers browsers, and publishes the new address as the
  Site address, which rebuilds the site for it. Problems the screen can explain throw `DomainError`. `severalDomains`
  says whether the host serves a site at more than one address, which admin addresses need (see Admin addresses).
- **Rate limits:** every backend's `fetch` goes through `withRateLimits()` (core's `rate-limits.ts`), which waits for a
  429, or GitHub's 403 that says its limit was reached, as long as the host's `Retry-After` or reset header asks, up to
  `MAX_RATE_LIMIT_WAIT_MS`, a few times, and otherwise throws `RateLimitError`, which the Claude connector's tools put
  in words. GitLab's backend also lists its own commit's files from the commit it made them on and what it wrote
  (`carryTree()`, with git's blob ids, which `FakeRepo` uses too, `gitBlobSha()`), sharing what it has read with its
  drafts' backends (`caches`), so a run of saves to a draft doesn't list every folder again each time.
- **Addresses:** anything that goes into a host's API addresses is checked first, since `encodeURIComponent()` leaves
  `.` and `..` as they are: paths and branches with `isPlainPath()`, repositories' `owner/name` with
  `isRepositoryName()` (both in core's `content/store.ts`), domains with `normalizeDomain()`, and update targets with
  `isUpdateTarget()`. A backend's own addresses (`apiUrl`, `webUrl`, GitLab's `url`, the sign-in service) go through
  `hostAddress()` (`hosts.ts`): `https://`, or `http://` on this computer, with nothing that could send tokens
  elsewhere. Every backend's `write()` refuses a path `isPlainPath()` doesn't take. Redirect sign-ins read what the tab
  kept with `pendingSignIn()`, which forgets what it can't read, after taking the code or token out of the address.
- **Sign-in problems** throw `SignInError` with a `problem` the admin panel turns into text. Backends never supply UI
  text; token links name string-table keys instead.
- **Fakes:** each backend package exports a fake of its host's API from `@goodfellow-cms/<host>/testing`, built on
  `FakeRepo` from `@goodfellow-cms/core/testing`. Unit tests pass the fake's `fetch`; end-to-end tests route the
  browser's requests to its `handle` with `routeToFake()`. Never import `/testing` entry points from code that ships.

## Hosting anywhere

- **Any host:** a site is static files, so it can be hosted anywhere; the setup files Goodfellow writes are for GitHub
  Pages, GitLab Pages, Cloudflare Pages, Cloudflare Workers, Netlify, and Vercel, and the docs' Host anywhere page
  (`any-host.md`) says what any other host needs: the build's folder, `404.html`, the headers in `_headers`, the
  redirects' pages, how addresses end, and `goodfellow nightly`, `due`, and `update` for the rest. Nothing outside the
  setup files may require one of the six hosts: where the admin panel can't tell the host (`outsideHost()` gives
  `undefined`), screens explain rather than fail (the Domain screen's `domain.elsewhere.other`, the Updates screen's
  `updates.needsSetup`), build status follows any workflow run or deployment for the commit, and `goodfellow admin add`
  and `check` work on any host, expecting the sandbox header only where the setup files name one that sends it.

## Goodfellow Cloud

- **Planned, not built:** Goodfellow Cloud would set up and run, for its sites, what owners put online themselves today
  (the sign-in worker, a token broker, the connector service, and media storage), and later hosting, once enough
  organizations are interested. The docs' Goodfellow Cloud page (`goodfellow-cloud.md`), the README and the docs site's
  `/cloud` page say so without prices, dates, or what enough means; `/cloud`'s waitlist is a Form block posting to
  Web3Forms through the docs' own `content/site.json` `forms`, with `/cloud/thanks` as its thank-you page.
- **The core is always free:** never make something Goodfellow does work only through Cloud. Everything Cloud would run
  stays possible, documented, and supported for owners who run it themselves (it charges for convenience, never
  capability), sites never need it, and the docs and code never promise a free hosted service.

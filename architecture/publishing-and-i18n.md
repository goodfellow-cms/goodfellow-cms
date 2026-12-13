# Publishing, Languages, and Multi-Repo Sites

Detailed reference for scheduled publishing, nightly builds, multilingual sites, editors' limits, copies of a site, and
separate content repositories. See [AGENTS.md](../AGENTS.md) for repo-wide rules.

## Scheduled publishing

- **Files:** page and entry files have optional `showFrom` and `hideAfter` beside `version` (`scheduleShape` in
  `content/schemas.ts`), wall-clock times `YYYY-MM-DDTHH:MM` in the site's `timeZone` (UTC without one); Markdown items
  have them in front matter, where fields' lowercase names can't clash with them. `pageFileChange()` and
  `entryFileChange()` take the schedule as a required argument, so every caller decides: pass the file's own
  (`page.content`, `entry.content`) to keep it, since leaving it out shows the page at once.
- **Not published yet:** page and entry files may have `notPublished: true` beside `version` (`scheduleShape`; camel
  case, so no field's name can clash with it in Markdown items' front matter), which `FileDetails` carries through every
  save, `isOnSite()` and `shownContent()` treat as hidden, and `scheduledChanges()` leaves out. New pages, duplicates,
  and translations of pages and items start with it (`pages-screen.tsx`, `translations.tsx`); `published()` takes it
  out, which the page and item editors' Publish does (`PuckEditor`'s `toChanges(data, { draft })`, never Add to draft),
  as does the Pages screen's **Publish** (`PublishPageButton`). `ScheduleStatus` says **Not published yet**, and the
  Pages screen offers, no View for it. The connector, and imports don't set it, since the connector's changes go live
  only when a draft is published.
- **Applied by builds:** `shownContent(content, now)` (`content/schedule.ts`) is the site as visitors see it: without
  pages and entries their schedules don't show, and without menus' links to them. `goodfellow build`, `goodfellow dev`,
  the dev API's calendar files and Next.js's `loadSite()`, export helpers, and redirects use it; the admin panel, the
  Claude connector, and the content checks use the site as loaded, so links to scheduled pages aren't errors. Times
  become instants only through `scheduleInstant()` (`zonedInstant()`).
- **Rebuilds:** a backend's `scheduledBuilds` (`ScheduledBuilds` in core's `scheduled-builds.ts`) says when changes go
  live (`timing()`: `exact`, `hourly`, `nightly`, or `none`, from the site's setup files). GitLab is `exact`: `sync()`
  keeps a pipeline schedule for each upcoming time (`gitlabScheduledBuilds()`, described with
  `SCHEDULED_BUILD_DESCRIPTION`, in UTC, with `GOODFELLOW_SCHEDULED_CHANGE` set, which the starters' `.gitlab-ci.yml`
  reads to skip the nightly update; a schedule that couldn't get it is deleted; GitLab's crons have no year, so one
  `sync()` couldn't remove builds the site again a year later), which the admin panel calls once the site loads and
  whenever the upcoming times change, with the times it listed last as `known` (`stopsScheduledBuild()`), so a build
  still to come is stopped only where that editor saw it scheduled, never one someone else scheduled after they loaded
  the site; Developers need merge permission on the main branch for it, which `letEditorsPublish()` gives. Bitbucket is
  `exact` too, where `bitbucket-pipelines.yml` has the `scheduled` pipeline that only calls Vercel's deploy hook:
  `bitbucketScheduledBuilds()` keeps a Pipelines schedule for each upcoming time, which can't carry variables or names,
  so it's a seven-field cron with the year pinned (`bitbucketCronAt()`, read back with `bitbucketCronInstant()`) that
  runs once, and `sync()` removes past ones; it uses the owner token where there is one, and throws
  `ScheduledBuildsError` (`not-allowed`) where the sign-in can't add schedules. GitHub is `hourly` where the site has
  the starters' `.github/workflows/scheduled.yml`, which runs `goodfellow due` (`scheduleDue()` and `reportDue()` in
  `@goodfellow-cms/core/node`, `dueChanges()` since the workflow's last successful run) each hour and dispatches
  `deploy.yml` only when something came due, so `deploy.yml`'s runs stay the nightly ones the Updates screen reads.
  `separateSetupFiles()` writes a `scheduled.yml` for content repositories on GitHub Pages too. Sites Cloudflare Pages
  builds keep the same timing: their `scheduled.yml` dispatches their `deploy.yml`, and GitLab's schedules run their
  `update` job, both of which ask Cloudflare to rebuild through the project's deploy hook (`CLOUDFLARE_DEPLOY_HOOK`).
- **The admin panel:** `schedule.tsx` has `ScheduleFields` (the Pages screen's Schedule dialog, and the item editor's
  `_schedule` root prop, which no field can be named), `ScheduleStatus` in lists, and `ComingUp` (`upcomingChanges()`)
  at the top of the Pages screen. Scheduling on a site without a time zone gives it the computer's
  (`scheduleSettingsChanges()`). Where the backend's `repositoryVisibility()` says the repository is public or internal,
  it warns that scheduled content can be read there early.

## Nightly builds

- **The build record:** `goodfellow build` and `goodfellow-next finish` write `goodfellow-build.json`
  (`BUILD_RECORD_PATH`, `BuildRecord` in core's `build-record.ts`, `writeBuildRecord()` in `node-build-record.ts`): the
  commit (`builtFrom()`, from git, or the host's variables where there's no git folder), the content repository's where
  it's in the folder, the Goodfellow release, and `currentUntil`, the earliest of the dates rendering reported and the
  next scheduled change (`currentUntil()`).
- **Dates:** whatever shows something by today's date says when it would show something else with `changesOn(date)`
  (`YYYY-MM-DD` in the site's time zone; too early only builds sooner). `shownOccurrence()`, `isUpcoming()` and
  `monthsAround()` do it themselves; the Calendar block reports a month's tomorrow (it marks today), a list's events
  ending and coming within it, and another calendar's tomorrow; lists report dates passing out of "Today and later".
  Blocks of a site's own that read `todayIn()` should do the same. Dates are kept on `globalThis` (`nextDateChange()`,
  `resetDateChanges()`, `onDateChange()`), since a build can load core more than once; `next build` renders in several
  processes, so `withGoodfellow()` names a folder (`BUILD_DATES_ENV`, `.next/goodfellow-dates/`) where each writes its
  earliest (`reportDatesTo()`), which `goodfellow-next finish` reads (`reportedDate()`).
- **The check:** `goodfellow nightly` (`nightlyCheck()` and `reportNightly()` in `@goodfellow-cms/core/node`'s
  `node-nightly.ts`) reads the live site's record from the Site address and says `build` when it can't be read, the
  commit differs, `currentUntil` has passed, or an update is available, and `update` when `chooseUpdate()` would install
  one (or site files are behind), with `NightlyMode` (`GOODFELLOW_NIGHTLY`, `NIGHTLY_VARIABLE`: `changed`, `always`,
  `off`); it writes them to `GITHUB_OUTPUT` or `--output`. `goodfellow due` is also due the first check after
  `currentUntil` (`DueResult.dated`). The starters' `deploy.yml` (and `githubUpdateJobs({ nightly })`,
  `nightlyBuildCondition()` for Cloudflare's) runs it in a `check` job whose condition reads `vars.GOODFELLOW_NIGHTLY`,
  gating `update` and `build`; their `.gitlab-ci.yml` runs it in the pages job on the nightly schedule and, when nothing
  changed, publishes the last pages job's artifacts again (downloaded with the job token), since a pages job must
  publish. Setup files of content repositories and Vercel sites still build every night. Updates can't change a site's
  GitHub workflows (the job's token can't write `.github/workflows/`), so older sites keep their setup until a developer
  copies the starter's.
- **The admin panel:** a backend's `updates.nightly` (`NightlyBuilds`: `supported()` from the setup files, `get()`,
  `set()`) keeps the setting (GitHub: the repository variable, with the owners' app's Variables permission, a
  `LATER_PERMISSIONS` one; GitLab: the nightly schedule's `active` and its variable), and `updates.rebuild()` builds
  without updating (GitHub: dispatching the workflow with no `update`; GitLab: a pipeline with `GOODFELLOW_REBUILD`).
  The Updates screen shows both, and follows a rebuild with `useAdmin().followBuild()`.

## Several languages

- **Where a page's language is:** the main language's pages are at the site's address; each other language's
  (`content/site.json`'s `languages`, with `translations` of the site's `title`, `description`, and `titleTemplate`) are
  under its code, `languagePrefix()` (`/es`), so `pathLanguage()` and `pageLanguage()` read a page's language from its
  address. Items say theirs (`inLanguage`, `entryLanguage()`), and their pages are under their language's code
  (`entryPathIn()`, `languagePattern()`, or a collection's `languagePaths`); use those, never `entryAddress()` with a
  collection's `path`, wherever items' addresses are worked out. Item names stay unique within a collection whatever
  their language. `content/languages.ts` in core has it all, with no React.
- **Translations:** a page's `translationOf` is the address of the main language's page it translates, and an item's the
  name of the item; `translatedFrom` is `translationHash()` of that page's data or item's fields when it was translated,
  so `translationState()` says `missing`, `current`, or `outdated`. `pageTranslations()` and `entryTranslations()` group
  them; `checkSite()` warns about a translation of something not in the main language (`bad-translation`), and about
  pages and items in the main language with no translation into a language (`missing-translation`) or one that's out of
  date (`outdated-translation`), which `publishProblems()` shows only when the publish brings them, as it does every
  warning, so they don't come back on every publish; a missing `translationOf` target is a missing link, since
  `mapSiteLinks()` visits it. Moves keep them linked (`movePageChanges()` relinks pages' `translationOf`;
  `moveEntryChanges()` renames items'), and deleting a page or item unlinks its translations (`unlinkTranslations()` in
  the admin panel). `FileDetails` (`fileDetailsOf()`) carries them through `pageFileChange()` and `entryFileChange()`
  with the schedule, so callers that change a schedule use `withSchedule()`.
- **The site in a language:** `contentInLanguage(content, code)` (`contentForPage()` for a page) gives localized
  settings (`localizedSettings()`: its `language`, and the main one as `mainLanguage`, never stored; read the main
  language with `mainLanguage()`), that language's menus (`content/menus.json`'s `languages`, falling back to the main
  language's by name, `menusIn()`), its header and footer (`content/layout/header.es.json`, `layoutIn()`), and only its
  items. `preparePage()` and `blockWithPages()` use it, so blocks, feeds (`/es/feeds/…`), calendar files
  (`/es/calendars/…`) and structured data see one language; it takes the site as loaded and returns a site already shown
  in a language as it is. `languageLinks()` and `pageAlternates()` need the site as loaded, with every language's items.
- **Rendering:** `useSite().languages` (`LanguageLink`s) feeds the Language switch block (`language-switch.tsx`), and
  `useSite().home` the site name's link. `pageHead()` gives a page's head in its language with `hreflang` `alternates`
  (with `x-default`, only with the Site address, never for pages blocks add), and `sitemapPages()` lists them for both
  renderers' sitemaps. Next.js's layout can't know the page, so on a site in several languages `goodfellowPages()`'s
  `Layout` prepares the header and footer in each language, each given a `languageMap()` (every page's translations,
  read with `languageLinksAt()` from `content/language-map.ts`, which has no imports), and `ByLanguage` picks one in the
  browser from the address, giving it the address through `CurrentPathProvider` (`useCurrentPath()`); the Language
  switch then renders `LayoutLanguageList` (`language-switch-client.tsx`, a build entry of its own, as is
  `language-switch-view.tsx`, which it shares with the server's markup, or tsdown would put both in one chunk without
  the directive). `PageLanguage` sets `<html lang>` after navigation, and `goodfellow-next finish` writes it into
  exported pages (`writePageLanguages()`) before indexing. Pagefind keeps an index for each `<html lang>`, so search
  finds only the page's language; the Search block starts Pagefind again when the language changes (`loadPagefind()`).
- **The admin panel** has languages of its own, which are each editor's, not the site's (see Admin panel's Languages).
  Site Settings' Languages tab (`languages-tab.tsx`) adds languages, which can't be renamed once published or removed
  while anything is in them; the Menus tab (`MenusTab`) gives a language menus of its own; the Pages screen and
  collections' lists show translations (`translations.tsx`: **Translate into**, which copies the page or item, **Mark as
  up to date**); the editor shows a page or item in its language (`PuckEditor`'s `language`), with a language menu in
  its header, like the Header & Footer editor's, that opens its translations or makes one (`PageEditorTranslations`,
  `EntryEditorTranslations`, sharing `TranslationMenu`); the Header & Footer editor picks a language
  (`layoutEditorHref(part, language)`), making or removing that language's own file; and the AI panel's **Translate
  into** (`AiTask` `translate`, `translationSchema()`) translates a page's blocks and settings, or an item's fields. The
  Claude connector's `get_site` lists the languages, and `save_item`, `get_menus`, and `save_menu` take one.
- **No version bump:** every field the languages added is optional, so content files without them read as before.

## Editors' limits

- **The file:** `content/permissions.json` (`PERMISSIONS_FILE`, `permissionsFileSchema` in core's
  `content/permissions.ts`, content kind `permissions`, loaded into `SiteContent.permissions`) gives each limited
  person, by sign-in name compared without case (`limitsFor()`), their `EditorLimits`: page sections by address (`/news`
  with what's under it and another language's page whose `translationOf` names a main language's page in it, where
  that page exists and no other page in its language translates it, never a page in the main language or one naming
  another language's; `/` every page), collections' items, `media`, `layout`, `menus`, and `languages`. People it
  doesn't name have no limits. `reviewers` names who reviews the rest, else every owner (`reviewersFor()`, never the
  person themselves). `isSettingsPath()` covers it; the Editors screen's Limits section (`permissions-section.tsx`)
  writes it with `permissionsFileChange()`.
- **The check:** `outsideLimits(content, limits, changes)` gives a `LimitProblem` for each file outside them, checking
  pages and items as they were and as the change leaves them, menus by the languages a change touches, and anything
  limits don't name (settings, redirects, collections' settings, the file itself) as `other`, so a move that relinks
  pages outside someone's sections is outside as a whole. It reads only `LimitsContent`;
  `limitsContent(source, changes)` reads just the files the changes touch, and `readPermissions()` the file, which the
  Claude connector and full-stack servers use rather than loading the site (see Claude connector's Reading little).
- **Where it's checked:** the admin panel shows what's outside as read-only (`limits.ts`: `mayChange()`,
  `useMayChange()`; Puck's `permissions` all off in the frame through `EditorOpen.readOnly`), and `useAdmin().publish()`
  and **Publish all** stop at `LimitsDialog` (`limits-dialog.tsx`), which submits the changes for review in a new draft,
  with `reviewers`, or through `Account.review` on full-stack sites; changes into a draft aren't checked, since drafts
  aren't live. The broker refuses `write` and `draft.publish` outside them (`decide()`'s `backend`, `BrokerRefusedError`
  `limits`), the connector's `publish` tool refuses and `submit_for_review` asks the reviewers, and `appApi()` answers
  `outside-limits` to writes and takes content changes in its `review` route. Only that last one holds against the
  person themselves: on static sites editors' own accounts can change any file, and the docs say so.
- **Reviews:** `Draft.submitForReview({ reviewers })` asks them through each host (GitHub's `requested_reviewers`,
  ignoring ones it refuses; GitLab's `reviewer_ids`, only the first on its free plan; Bitbucket's by `account_id` from
  workspace members, retrying without them where refused), `SiteDrafts.reviews()` lists open ones (`DraftReview`, only
  the repository's own, never a fork's with a draft's branch name), which `DraftBanner` shows owners first, and
  `branchDrafts()`'s publish and discard close them (`DraftHost.closeReview()`), since GitLab and Bitbucket keep them
  open when the branch goes.

## Copies of a site

- **What it is:** a copy of a site, such as staging, is built from another branch of the same repository with the same
  config. The backend's `branch` comes from the build's environment in the config, and what else differs is set where
  it's built, never in content, so merging the copy's branch brings nothing of the copy's with it: `GOODFELLOW_SITE_URL`
  (`SITE_URL_VARIABLE`) for its address and `GOODFELLOW_NO_INDEX` (`NO_INDEX_VARIABLE`) to keep every page out of search
  engines (`settings.noIndex`, which `getPageHead()` reads). `siteCopyFrom()` in core's `site-copy.ts` reads them, and
  throws in words for values it can't use. `docs/content/collections/docs/staging.md` says how to set one up.
- **Only builds see them:** `builtSiteSource()` in `@goodfellow-cms/core/node` is `fileSystemSource()` with
  `content/site.json` read as the copy is built (`withSiteCopy()`). Use it wherever pages, feeds, calendar files,
  sitemaps, redirects, or the build record are made (`goodfellow build` and `dev`, Next.js's `loadSite()`,
  `siteRedirects()` and every export helper), and never where content is saved: the local backend's `localFileStore()`
  keeps the plain `fileSystemSource()`, or Site Settings would save the copy's address. The nightly check reads the
  copy's address from the environment too.
- **The admin panel** gets the copy's details as `AdminSite.copy`, only to show them (the Domain screen's note). A copy
  at an address of its own leaves out the config's admin address (`adminSiteForCopy()`, `describedForCopy()`, used by
  both builds and the Next.js adapter's `admin()` and `siteDescription()`), since the main site's would send its admin
  panel there; guards follow the admin site that's left.
- **Sign-in:** the config's `copies` lists the copies' addresses, which `describeSite()` puts in `goodfellow-site.json`;
  the sign-in worker reads them from the main site's (`describedAddresses()`), and gives tokens to them as to the admin
  address: `https://` only, never `isLocalAddress()`, and not at all with a token broker.

## Content in a repository of its own

- **What it is:** a site can keep `content/` and `public/media/` in a repository of its own, so the tokens editors and
  full-stack sites' servers use can change the content but never the code. The config's backend points at the content
  repository with `contentOnly: true` (`GitBackend.contentOnly`, `ServerGit.contentOnly`); every backend then refuses
  other paths with `CodeChangeError` (`assertContentChanges()`, `isContentPath()` in core's `content/store.ts`),
  `appApi()` refuses them too and says so in the session, and the admin panel has no Blocks screen
  (`useAdmin().contentOnly`). Their `updates` follow the code repository's update job where the backend names it as
  `code` (`githubCodeUpdates()`, `gitlabCodeUpdates()`, `bitbucketCodeUpdates()`, with `SiteUpdates.code`, a
  `CodeRepository` the Updates screen reads `package.json` and its history from, and `no-access` where the sign-in can't
  see it); without `code` they have none, and the Updates screen only explains. Going back from the Updates screen skips
  the release it left in `content/updates.json` itself, since the update can't.
  `docs/content/collections/docs/content-repository.md` says how to set one up.
- **On disk:** the content repository is in the code's `content-repository/` folder (`CONTENT_REPOSITORY_DIR`), ignored
  by the code's `.gitignore` with the links. `setUpContentRepository()` in `@goodfellow-cms/core/node`
  (`node-content-repository.ts`) links `content/` and `public/media/` to it (`goodfellow content link`,
  `goodfellow-next content link`; junctions on Windows), so every tool finds the files where it always does, or copies
  them (`content copy`), as builds do, since Next.js doesn't copy linked folders into an export.
  `contentRepositoryProblem()` stops `goodfellow dev`, `build`, and `withGoodfellow()` with what to run when the content
  isn't in place yet. `goodfellow dev` keeps the links' real folders out of Vite's watcher too, and `update()` never
  writes `content/updates.json` there, since it's the content repository's.
- **Setup files:** `separateSetupFiles()` (core's `content-repository-setup.ts`) writes each repository's setup for each
  host: GitHub Pages and GitLab Pages build from the content repository, which checks out the code with read access
  only, while the code's repository runs the nightly update and starts the content repository's build after each change
  to the code; Cloudflare Pages builds from the content repository, which it reports builds to, with the build command
  `cloudflareContentBuild()` gives (cloning the code into `site/`), while the code's update job and the content's
  scheduled-change check ask it to rebuild through its deploy hook; Vercel builds from either (`CONTENT_BUILDS`,
  `contentBuildsFor()`), and the other repository asks it to rebuild through a deploy hook, in a job or workflow named
  `REBUILD_JOB`, which backends leave out of deploy status since it says nothing about when the site is live. On
  Bitbucket (Vercel only) the content repository's `bitbucket-pipelines.yml` (`bitbucketContentPipelines()`) rebuilds
  for scheduled changes, each night (`rebuild`, scheduled by an owner) and, where Vercel builds from the code, on every
  change; the code's (`bitbucketCodeRebuildPipelines()`) rebuilds on every change where Vercel builds from the content.
  Neither runs updates, so `bitbucketCodeUpdates()` reads the code's setup as missing. Whoever can push to the
  repository a host builds from controls the build, so sites whose build has secrets build from the code repository.
  `planSite({ content })` moves the content under `content-repository/`, swaps the setup files, and adds README
  sections; `create-goodfellow` (`--content`, `--build`) makes the content repository a git repository before the
  code's, so git doesn't count it as part of the code's. `separateSetupLinks()` says what else connects them, which the
  setup page sets up.
- **Setup page:** it creates the code repository with `NewSiteRepository.more` (the sign-in worker keeps the person's
  token for the next one), then the content repository with `link` (a `RepositoryLink`), which connects them before the
  content's files are written, since its first build reads the code: on GitHub, for private repositories, a read-only
  Ed25519 deploy key on the repository read and its private half, in OpenSSH's format, as an Actions secret of the one
  reading (`deploy-keys.ts`: Web Crypto keys, and libsodium's sealed box from `@noble/ciphers` and `@noble/hashes`,
  loaded only then); on GitLab, each project in the other's job token allowlist (needed even for public ones), the code
  project's publishing key (`addPublishingKey()`) and a nightly schedule. Where that fails, the site is still created,
  with `connect-unavailable`; on GitLab each connection is tried on its own (`connectProjects()`, then
  `scheduleNightly()` once the project has its files, since a schedule names the main branch), and the ones GitLab
  refuses come back as `CreatedSiteRepository.unconnected` (`UnmadeConnection`s, with what GitLab answered), which the
  setup page lists with links to where they're added.
- **Code tokens:** on GitHub, `github({ code })` asks the sign-in worker for a token for the code repository with each
  one for the site (`IssuedToken.code`, renewed together by `renewingToken()`). The worker gives one only where
  Goodfellow is installed there, the code's `goodfellow.config.tsx` names the site's repository, and the person can see
  it (owners: publish to it), with `CODE_PERMISSIONS`: Actions and Contents read, or for owners Actions write, never
  anything that changes code. Signing in works without one. The owners' app asks for Secrets for the setup page; where
  an installation hasn't accepted it, the setup token is made without it.
- **Tests:** `content-repository.spec.ts` runs a production build of the starter (`e2e/.site-content`) whose content is
  linked from `content-repository/`, with a content-only GitHub backend whose code repository the fake adds with
  `addRepo()`. `site-setup.spec.ts` creates sites in two repositories on both hosts; the fakes keep deploy keys and
  opened secrets (`FakeCreatedRepo`), and job token allowlists and schedules (`FakeCreatedProject`).

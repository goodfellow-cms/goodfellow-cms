# Themes and Plugins

Detailed reference for themes and plugins across core, CLI, Next.js, and the admin panel. See [AGENTS.md](../AGENTS.md)
for repo-wide rules.

## Themes

- **What a theme is:** an npm package named `goodfellow-theme-<name>` (or `@scope/goodfellow-theme-<name>`,
  `isThemeName()`) with the `goodfellow-theme` keyword (`THEME_KEYWORD`) and a `goodfellow-theme.json`
  (`THEME_MANIFEST`, `themeManifestSchema` in core's `content/themes.ts`): its title, `theme` (the same settings as
  `content/site.json`'s), and the files to install: `css`, `header`, `footer`, and a picture, `image`. Themes have no
  code, so installing one runs nothing, on any site. None live in this repository: Goodfellow's own, Harbor, is
  `goodfellow-cms/goodfellow-theme-harbor`, the example the docs' Themes page points publishers to, with a test that
  checks it with core's own functions. The docs' Themes page documents the format; keep it, and Harbor's README, up to
  date with `themeManifestSchema`.
- **Reading them:** `themes.ts` in core reads npm's registry (`searchThemes()`, `themeReleases()`, with provenance from
  `dist.attestations` and the repository npm checked with it, through `npm-packages.ts`, which plugins share) and a
  release's files from jsDelivr (`fetchTheme()`, which checks the header and footer as loading the site does), through a
  `ThemeFetch`, so core needs no DOM types. `chooseThemeRelease()` offers the newest release that's
  `THEME_RELEASE_AGE_DAYS` old, isn't deprecated, and whose `peerDependencies` range on `@goodfellow-cms/core`
  (`THEME_PEER`) includes `GOODFELLOW_VERSION` (`inRange()` in `updates.ts`, which reads npm's ranges and refuses ones
  it can't); a release without a range is never offered.
- **Installing:** `planTheme(site, theme, { layout })` works out the changes with no network access: the theme's
  settings into `content/site.json`'s `theme` one by one (`themeValues()`, `themeFromValues()`), its CSS at the start of
  the custom CSS between marks (`withThemeCss()`, `themeCssRegion()`, `THEME_CSS_END`, which a theme's CSS can't
  contain), its header and footer where the owner chose them, and the record, `content/styles/theme.json` (`THEME_FILE`,
  `themeRecordSchema`, the `theme` content kind), holding the release's settings and hashes of its CSS, header, and
  footer. An update (the same theme) replaces only what still matches the record and lists the rest as `kept`; another
  theme, or removing it (`theme` undefined), replaces what the theme before gave and lists owners' changes it replaces
  as `replaced`. `themeLoads()` lists what the theme would have browsers load besides Google Fonts, `/media/`, and data
  addresses (from its CSS with `themeCssLoads()`, its parts' classes, such as Tailwind's arbitrary `url()` backgrounds,
  and the settings of its header's and footer's blocks whose address the page loads, `THEME_LOADED_PROPS`, which a test
  in `@goodfellow-cms/blocks` keeps complete), which the admin panel shows before installing. A theme's header and
  footer may use only `THEME_LAYOUT_BLOCKS`, built-in blocks that load and run nothing (a site's own or registry blocks,
  such as Custom HTML, could run a theme's code), so `themeUnknownBlocks()` lists any other, which keeps them from being
  used, and `fetchTheme()` refuses a theme whose header or footer holds a `javascript:`, `vbscript:`, or `data:`
  address, or a `THEME_LOADED_PROPS` setting with a control character in it (`hasControlCharacter()`), which CSS reads
  otherwise than the URL parser `themeLoads()` uses does. The Section writes its background with `cssUrl()` (core's
  `base-path.ts`), which CSS reads back as the same address, leaving out one with a control character.
- **The admin panel:** Site Settings' Themes screen (`themes-screen.tsx`) searches, shows a theme's release, provenance,
  swatches, and a preview of any of the site's pages (`allPages()`) with the plan applied (`PreviewFrame`), and
  installs, updates, and removes it through `publish()`. Themes never update by themselves: nothing else, the nightly
  update included, touches the installed theme, and a newer release is only offered (**See version …**, which previews
  it) until an owner publishes it. The Updates screen warns when a newer release is outside the installed theme's range
  (`updates.themeRange`). Tests use `fakeThemes()` and `sampleThemeFiles()` from `@goodfellow-cms/core/testing`, which
  `themes.spec.ts` routes npm's and jsDelivr's addresses to.

## Plugins

- **What a plugin is:** an object a developer lists in the config's `plugins` (`GoodfellowPlugin`, made with
  `definePlugin()`, in core's `plugins.ts`), named like its npm package, `goodfellow-plugin-<name>` (`isPluginName()`,
  `PLUGIN_KEYWORD`), with `permissions` (`PluginPermissions`), and any of: `blocks` and `categories`, which
  `defineConfig()` adds to the config's own (`withPlugins()`, throwing a `PluginError` for a wrong name or a block's
  name taken twice, `pluginProblems()`); an `admin` module, its `screens`, `build` steps, and a `server` module, each
  named by module, never imported into the config, which loads in the browser too. `describePlugin()` puts it, without
  code, in `goodfellow-site.json` (`SiteDescription.plugins`), which is how the admin panel's page knows it. None live
  in this repository; `e2e/fixtures/plugins/greeter` is the tests' own. The docs' Plugins page documents the format.
- **Permissions are enforced where they can be:** `connect` is the plugin's frame's Content Security Policy
  (`pluginPolicy()`, `pluginFramePage()`); `files` is checked by the admin panel's page on every read, list, and publish
  (`pluginMayUse()`, `pluginMayList()`, `isPluginFile()`, never `content/code/`); `secrets`, `read`, and `write`
  (`isPluginWritePath()`: plain relative paths outside `RESERVED_WRITES`, the admin panel's and the builds' own folders
  and files, such as `admin/` and `_headers`) hold its build steps, each a Node process of its own with `--permission`
  (`runPluginBuildSteps()` in `@goodfellow-cms/core/node`'s `node-plugins.ts`, which makes declared write folders first,
  since Node takes a missing path for a file, refuses a write path with a link on the way to it or anywhere under it, or
  a file under it with another name (`linkOnTheWay()`, `linkWithin()`), since Node grants a path as it's spelled, and
  gives no reserved variables such as `GITHUB_TOKEN`, `GOODFELLOW_*`, or `NODE_OPTIONS`; `read` takes no patterns,
  `.git`, or files of secrets, `.npmrc` and `.netrc` among them, in any letter case or Windows short name,
  `isPluginReadPath()`, and no path part ending in a dot or a space or holding a `:`, which Windows reads otherwise, and
  no path that is really such a file, outside the site, or a link to nowhere, and no folder holding such a file or a
  link out of it or that can't be read through, `secretsUnder()`, since Node gives a folder's every file and follows
  links; it checks the declared paths and, for a plugin of the site's own, the folder its step is in (`ownFolder()`), or
  only the step's file for a step at the site's root, which is all it's given then, never a package in `node_modules`,
  which is given too). Server modules, steps' network requests, and blocks on the site's pages can't be held to
  anything, and the docs say so.
- **Admin frames:** each plugin's admin module is bundled with `pluginFrameEntry()` and `mountPluginFrame()` from
  `@goodfellow-cms/admin/plugin` (`plugin.ts`, with `plugin.css`, the admin panel's `--gfa-*` colors), as one classic
  script starting with `EDITOR_PRELUDE`, at `admin/plugins/<id>/` (`PLUGINS_PATH`, `pluginId()`, beside the editor's
  frames, `pluginFrameUrl()`, which names `index.html`): by `goodfellow build` (`buildPluginFrame()` in the CLI's
  `plugin-frames.ts`, on its own Vite config), `goodfellow dev` (`devPluginFrames()`, each built the first time it's
  asked for), `goodfellow-next finish` (`writePluginFiles()` in `@goodfellow-cms/next/export`, into the export or
  `public/`), and `next dev` (`dev-editor.ts`), the last two with Rolldown (`plugins.ts` in `@goodfellow-cms/next`,
  which loads the config in Node with `loadSiteConfig()` only where it lists plugins of its own or `plugins/installed/`
  lists any, `configHasPlugins()`). The page side is `plugin-frames.tsx`: `PluginServices` makes each plugin's hidden
  service frame the first time something asks it, `PluginScreenFrame` draws a screen at
  `#/settings/plugin/<id>/<screen>` (listed after a divider in `SettingsSidebar`), and `pluginHandlers()` answers only
  what `frame/plugin-protocol.ts` allows. Blocks in the editor ask services with `useSite().callPlugin` (the editor
  frame's `plugin.call` request, which only editor frames may send). A screen's frame is the whole screen, with no
  heading of the admin panel's (plugins draw their own), and as tall as its body, which it reports (`resize`, at most
  `MAX_SCREEN_HEIGHT`). A config's `options` for a plugin (`PluginOptions`, JSON, at most `MAX_PLUGIN_OPTIONS`) reach
  its admin module through `describePlugin()`. Serving a frame distributes what it bundles, so every one of those builds
  adds `licensesPlugin()` (`node-licenses.ts` in `@goodfellow-cms/core/node`), which writes `LICENSES_FILE`
  (`LICENSES.txt`) beside the frame from its chunks' modules (`bundledPackages()`: each module's nearest named
  `package.json`, its license, its repository or else npm as where its source is, and its license files;
  `licenseNotices()`, each text once), and `pluginFramePage()`'s `licenses` links it.
- **Build steps** run once Goodfellow has written everything but the build record, the search index, and the guards, so
  those cover what steps wrote; a failed step (`PluginBuildError`) stops the build. `goodfellow build` returns them in
  `BuildResult.pluginSteps`.
- **Server modules** answer `plugins/<id>/…` in `appApi()` (`AppApiOptions.plugins`, `goodfellowApi({ plugins })`, which
  the site's API route imports, since Next.js bundles only what it imports), before its same-origin check, so webhooks
  reach them, and are told who's signed in (`PluginServerEditor`, with their `limits`) only for requests from the site's
  own pages. The admin panel's page sends plugins' frames' `server()` requests there with `APP_API_HEADER`
  (`Account.plugins`), only to addresses under the plugin's own (`pluginServerAddress()`, which refuses `..` in any
  spelling, since browsers read `%2e%2e` as `..`), never following a redirect (`askPluginServer()`), which would carry
  the person's cookies and that header elsewhere.
- **Early updates:** an owner may install an update of a plugin or theme the site has before it's `RELEASE_AGE_DAYS` old
  only where the release installed and the new one were built by the same repository and workflow file, by their
  provenance (`mayInstallEarly()` in core's `provenance.ts`, DOM-free, which reads attestations without checking them,
  `readProvenanceSource()`, `provenanceAttestation()`, `sameSource()`), and from the same branch, or tags of the same
  form (`sameRef()`), which the admin panel checks too, with the ref the install record keeps
  (`provenanceSourceSchema`); never a first install, never by version number, never by itself. Install records keep
  `provenance` (where the release was built) and `early` (`earlyInstallSchema`: the release it updates, the repository,
  and workflow), on `installedPluginSchema` and `themeRecordSchema`; sites that installed a release before keep reading
  its provenance from npm. Enforcement is where the site is built, never the browser: `node-provenance.ts` in
  `@goodfellow-cms/core/node` verifies Sigstore bundles with `sigstore` (loaded only there, `sigstoreVerifier()`, with
  the workflow's certificate identity, `signerIdentity()`, GitHub's and GitLab.com's, and the statement's subject digest
  against npm's `integrity`, `verifiedSource()`), `checkEarlyInstall()` checks both releases; `writeEarlyLockfile()`
  (the `goodfellow-early` bin of `@goodfellow-cms/core`, which lockfile jobs run with `EARLY_COMMAND`, `npm exec` at the
  release of core the site names, never from its own packages, when `EARLY_CHECK` finds an early record) writes the
  lockfile with the rest at three days old and each early plugin with `--before` its own publish time, then checks that
  every other release those installs added is three days old too (`youngReleases()`, from npm's `time`, for releases
  from npm's registry that aren't in a package's own tarball, `lockedReleases()`), failing loudly, with the lockfile put
  back, where one isn't or the registry can't say; the starters' build jobs don't run after the lockfile job failed.
  Themes have no lockfile, so `goodfellow build` and `goodfellow-next finish` run `checkEarlyTheme()`, which reads the
  release before from git's history, and stops a build whose checkout is too shallow to have it while the release is
  still young. `appApi()` checks early installs in `write` and `review` (`earlyInstallsIn()` in core's
  `early-installs.ts`, then `AppApiOptions.provenance`, an `EarlyInstallCheck` such as `nodeProvenance()`, which
  `goodfellowApi({ provenance })` passes on), owners only, answering `early-refused` with reasons, or
  `early-unavailable` without a check, since Sigstore needs Node; the session's `earlyInstalls`
  (`Account.earlyInstalls`) says whether the server checks them, and the Plugins and Themes screens offer **Install
  now** on full-stack sites only where it does. The broker asks before them in its own words (`confirmEarly`,
  `theme-early`). The admin panel offers **Install now** only to owners, and on the Plugins screen only where the setup
  runs it (`writesEarlyLockfile()`). Tests use `fakeVerifier()` and the fakes' attestations
  (`FakeThemeRelease.workflow`, `builtBy`, `badSignature`).
- **Tasks** (`tasks`, `PluginTask`, core's `plugin-tasks.ts`) are work an admin module asks the site's CI to do with
  secrets the admin panel never holds (`api.task(id, input)`, the plugin frame's `task` request): the page checks the
  plugin declared it, makes a key pair for that request alone (`taskKeys()`), and calls the backend's optional `tasks`
  (`PluginTasks`, both backends: GitHub's `githubTasks()` sends a `repository_dispatch` (`TASK_EVENT`) that the
  starters' `.github/workflows/plugin-task.yml` (`githubTaskWorkflow()` in `task-setup.ts`, `TASK_WORKFLOW`) answers on
  a branch of its own (`TASK_BRANCH_PREFIX`), read and deleted, from a job that runs none of the site's code, after a
  `describe` job and a `task` job; GitLab's `gitlabTasks()` starts a pipeline whose `plugin-task` job
  (`gitlabTaskJob()`, `TASK_JOB`, after `TASK_DESCRIBE_JOB`, with `GITLAB_TASK_RULE` keeping `pages` out) leaves it as
  an artifact; Bitbucket's `bitbucketTasks()` runs the `plugin-task` custom pipeline, which leaves it on a
  `TASK_BRANCH_PREFIX` branch, since step logs redirect to storage browsers may not read). A task runs in two parts
  (core's `node-task-runner.ts`), since loading the config runs every package it imports, plugins' own included, unheld,
  and on Linux a process reads its parent's starting environment (`/proc/<pid>/environ`), so loading it apart in the
  same job as the secrets (`sitePluginsApart()`, with only `PASSED_ON`'s variables) doesn't keep them from it:
  `goodfellow task --describe` and `goodfellow-next task --describe` (`describeTask()`, `writeTaskDescription()`, given
  a `ConfigLoader`: the CLI's own entry `task-config.ts`, `loadTaskConfig()` in `@goodfellow-cms/next/export`) write the
  task down (`TaskDescription`, `TASK_DESCRIPTION_FILE`) in a job with no secrets (GitHub's `describe` job, GitLab's
  `TASK_DESCRIBE_JOB`, Bitbucket's first step), and the job with them installs `@goodfellow-cms/core` from npm's
  registry into a folder of its own (`mktemp -d` on GitLab and Bitbucket, whose runners can keep `/tmp` between jobs),
  with no user's npm settings or cache (`--userconfig=/dev/null`, a cache in that folder), at the exact release
  `package-lock.json` installs, with `--before` a day after npm published it, as `installedBefore()` gives updates
  (`TASK_CORE_RELEASE`, refusing anything but a release; `taskRunnerInstall()`), runs `npm ci --ignore-scripts`, and
  runs its `goodfellow-task` bin (`runDescribedTask()`), which never loads the config: it reads the secrets with
  `taskSecretsFrom()` (which also reads GitHub's `GOODFELLOW_SECRETS`), checks the description as the site's code wrote
  it (`describedTask()`: the request's plugin and task, the plugin's own module, `isPluginsOwnModule()`, from its
  package for a plugin `installed.json` names, never a site file, `pluginProblems()`, no more than `installed.json`
  approved, and no more than the plugin's `goodfellow-plugin.json` says, which the runner reads itself, from the package
  or, for a plugin of the site's own, the nearest one beside or above its task's module, `siteManifestPaths()`, refusing
  a plugin with none), runs it with `runPluginTask()`, held as build steps are, and seals the answer to the request's
  key (`sealTaskAnswer()`, ECDH and AES-GCM), which only the page opens (`openTaskAnswer()`), so a task's output never
  needs to be secret from the repository. GitLab gives every job every variable that isn't scoped to an environment, so
  its task job alone is in `TASK_ENVIRONMENT`, which owners scope plugins' variables to; Bitbucket gives every step
  every repository variable, so there only the plugin's own code is held to its secrets. None of it holds against
  whoever can publish the site's code, and the docs say so. `goodfellow task` without `--describe` (`runTask()`,
  `writeTaskResult()`) is the one-job run of sites' setups from before 0.9, which updates can't change. The dev API runs
  tasks on the computer (`DevApiOptions.tasks`, `localStore().tasks`); full-stack sites pass them through the app API's
  `task` route, which wraps the input with who asked, their role and their limits (`withTaskEditor()`,
  `pluginEditor()`), which `runPluginTask()` unwraps (`taskInputParts()`, which reads no one from details not as the
  server writes them) into `PluginTaskContext.editor`; the wrapper counts toward `TASK_INPUT_LIMIT`, an editor's limits
  allow nothing where the permissions can't be read, and a plugin's own input can't take the wrapper's form
  (`reservedTaskInputProblem()`, which the admin panel, the dev API, and the server check), since only that server can
  start the site's tasks there (elsewhere editors start them with their own access to the repository, so it's left out);
  the broker asks before a task's first run, then runs it again unasked while the page is open. Problems are
  `PluginTaskError`s, which the admin panel words with `plugins.task.*`. Backends say where tasks' secrets are kept
  (`PluginTasks.secretsPlace()`, a `TaskSecretsPlace`: GitHub's form for a new Actions secret, GitLab's CI/CD variables,
  Bitbucket's repository variables, the dev servers' `.env.local` (`DEV_SECRETS_FILE`, which the dev API reads as each
  task runs, and the sites' `.gitignore` leaves out), or a full-stack site's server with its CI), and
  `pluginSecretsHelp()` (`plugin-secrets.ts`) words the steps with the plugin's declared secrets (`plugins.secrets.*`)
  for `api.secretsHelp()`; `api.openSecretsLink()` opens only the links it gave, since frames can't open tabs. Task
  branches are left out of Vercel's previews (`git.deploymentEnabled`). Content repositories can't run them yet.
- **Media storage:** a plugin with `mediaStorage` keeps the site's media outside the repository: its admin module's
  `media` (`PluginMediaStorage`: `ready`, `upload` of a batch, `remove`) answers the Media screen through
  `usePluginMedia()`, and `content/media-storage.json` (`MEDIA_STORAGE_FILE`, content kind `storage`, written with
  `mediaStorageFileChange()` and `withStoredFiles()`) lists the files it keeps by `/media/` address. `shownContent()`
  maps those addresses to the storage's (`withStoredMedia()`), so builds, `goodfellow dev`, and Next.js show them from
  there; `checkSite()` counts them as the site's media; previews and the editor's frames list them with `allMedia()`.
  The Media screen moves the site's own files there and back (`MoveToStorageDialog`, `MoveBackDialog`), and the Plugins
  screen won't remove a plugin that keeps files. Goodfellow's own is S3 storage, `goodfellow-cms/goodfellow-plugin-s3`,
  whose `sign` task returns presigned addresses for the browser.
- **Page editors:** a plugin with `editor` (`PluginEditorOptions`: a `title`, and `kinds`, pages unless it lists
  `header`, `footer`, or `template`, `PLUGIN_EDITOR_KINDS`; items' fields stay in Puck's item editor) draws a page
  editor in its frame in place of Puck's, for whoever chooses it in the editor's header (`useEditorChoice()` in
  `plugin-editor.tsx`, remembered in `localStorage`). Its admin module's `editor.mount()` gets a `PluginEditorSession`
  (what's edited as Puck's `Data`, the blocks it may use and the page settings' fields from the site's description, the
  site's settings and pages, `change()`, `chooseMedia()`, `sharePreview()`, `draw()`, `fields()` and `styles()`) and may
  return `PluginEditorControls` (`data`, `set` for the AI assistant's changes, which `applyEditorChange()` makes as Puck
  would, `undo`, `redo`); the frame's `editor` mode in `frame/plugin-protocol.ts` carries them, and only editor frames
  may send `editor.change`, `media.choose`, `editor.sharePreview`, `editor.draw`, `editor.fields`, and `editor.styles`.
  `fields()` is `SiteCodeService.blockFields()`: a block's fields as its `resolveFields` makes them in the page edited,
  with `siteMetadata()` of the prepared page as Puck's `metadata`, as JSON like the description's, for blocks it marks
  `resolvesFields`; it's optional in the session's type, since older admin panels lack it. `draw()` is
  `SiteCodeService.drawBlock()` (`site-code.ts`, run in the frame with the site's code by `localSiteCode()`): one of the
  blocks the editor may use, drawn in the page edited with the config for what's edited, each of its slots holding only
  a block of drawing's own that leaves an empty `DRAWN_SLOT_ELEMENT` (`<gf-slot data-slot>`) where its blocks go,
  without the element Puck puts a page's blocks in or the page's photo credits, places for slots the block's own markup
  made (drawing marks its own for each drawing, `DRAWN_MARK`), or what would style or run in the plugin's page
  (`<style>`, `<link>`, `<script>`, `on…` attributes, `srcdoc`, in templates' content too), as Custom HTML used as
  written could hold; `styles()` (`PluginEditorStyles`) is the editor's `siteCss()` and `themeToCss()` as `stylesheets`,
  the previews' Tailwind source (`preview.themeCss` and the custom CSS) as `tailwind`, for `@tailwindcss/browser`, and
  `googleFontsUrl()` as `fonts`, which only editor plugins' frames may load (`pluginPolicy(permissions, { editor })`,
  `pluginFramePage()`'s `editor`). Their frames (`gfa-plugin-editor`) get `plugin.css`'s colors and font, never the
  screens' spacing and plain element styles, which would reach the site's blocks. They show the site's media as Puck's
  frame does (`showEditorMedia()` in `plugin.ts`: `showMediaInPreview()` over the frame's page, with `keep` leaving text
  edited in place alone, since its HTML is read back into content; uploads not yet published through the editor frame's
  `media.bytes` and `media.remember`, and the storage through `media.storage`), which `PluginEditorSession.showsMedia`
  tells plugins, so they leave `/media/` addresses as they are; a storage plugin's origin is in their `img-src` and
  `media-src` (`mediaStorageOrigins()` in `@goodfellow-cms/core/node`, read where frame pages are written,
  `pluginFramePage()`'s `media`). Pasted HTML becomes blocks with `htmlBlocks()` (`wordpress/paste.ts` in
  `@goodfellow-cms/core/wordpress`), which editor plugins import themselves. `PuckEditor` keeps the header, shows
  `PluginEditorFrame`'s spinner until the frame says it's open, and publishes only what passes `checkEditedData()`
  (core's `content/edited-data.ts`: the site's blocks, values fitting their fields or as the editor opened them, any
  plain value for a choice of a block whose fields change with it, `resolvesFields` in the description, ids of their
  own, and undeclared props only as the editor opened them, a block counting as opened only with the same id and type,
  each problem named by its block and setting), which also guards switching back to Puck: switching takes what's edited
  along (Puck's current data, fetched with `editor.data`, or the plugin's checked data), and asks before leaving behind
  changes that fail the check (`editor.plugin.switchLoses`). Its frame never loads the site's config or blocks' code.
  Installing one shows that it offers an editor, and `unapproved()` counts an editor, and each kind it edits, as
  something to approve. `e2e/fixtures/plugins/outline` is the tests' own (`editor-plugins.spec.ts`).
- **Installing from the admin panel:** Site Settings' Plugins screen (`plugins-screen.tsx`) finds plugins on npm
  (`searchPlugins()`, `pluginReleases()` in core's `plugin-packages.ts`, over `npm-packages.ts`, which themes share:
  `packageReleases()`, `chooseRelease()`, `RELEASE_AGE_DAYS`, `GOODFELLOW_PEER`), reads what each says it does from its
  `goodfellow-plugin.json` (`PLUGIN_MANIFEST`, `pluginManifestSchema`, written by authors with `pluginManifest()`, read
  with `fetchPluginPackage()`, which checks it as `pluginProblems()` would) and what its packages' code could do
  (`reviewPluginPackages()` in `package-review.ts`: the plugin and the packages it needs, at the releases
  `npm install --before` would take, `resolveRange()`, read from jsDelivr as text, `codeNotes()`, at most
  `MAX_REVIEWED_PACKAGES`). `planPluginInstall()` and `planPluginRemove()` write `package.json` (`withDependency()`, an
  exact release), the record `plugins/installed/installed.json` (`INSTALLED_PLUGINS_FILE`, `installedPluginsSchema`,
  with what was approved) and `plugins/installed/index.ts` (`installedPluginsIndex()`), which every site's config
  imports as `installedPlugins`, adding the import to older configs with `withInstalledPluginsConfig()` (`CONFIG_FILE`).
  The index wraps each package's default export in `installedPlugin()`, which throws a `PluginError` (`not-approved`,
  `unapproved()`) for a plugin asking for more than its record, so the site never loads with it. `plugins/installed/` is
  in `EDITABLE_FOLDERS`.
- **Where:** `useAdmin().pluginInstalls` is `publish` at a checked admin address or with a token broker (whose dialog
  names the plugins a publish installs and what they ask, `pluginQuestion()` in the broker's `policy.ts`, and refuses a
  record that `plugins/installed/index.ts` or `package.json`'s dependencies don't match, `pluginFilesFit()`), `review`
  on full-stack sites for owners (`Account.review`, `appServer().review()`, the app API's `review` route, which takes
  only `isPluginInstallPath()` files, opens a draft and submits it, and refuses `plugins/installed/` in `write`), and
  nothing elsewhere. Installs also wait for the site's setup to write the lockfile (`writesLockfile()` on its
  workflows): the starters' `deploy.yml` (`githubLockfileJobs()` in core's `lockfile-setup.ts`: `lockfile` writes it
  with `LOCKFILE_COMMAND`, `npm install --package-lock-only --ignore-scripts --before=…`, when `LOCKFILE_CHECK` finds
  `package.json` names what `package-lock.json` doesn't, in its root's entry or as an entry of its own, and
  `publish-lockfile` publishes it, running none of the site's code, once `LOCKFILE_REGISTRY_CHECK` finds it takes new
  packages only from `UPDATE_REGISTRY` (GitLab's step runs it too); the starters' GitHub Pages setups check it first in
  `build` itself (`BUILD_LOCKFILE_STEP`, before any of the site's code), which does nothing else where it's out of date,
  and only then run the two (`githubLockfileJobs({ afterBuild: true })`) and `build-lockfile` (`BUILD_LOCKFILE_JOB`)
  with the newest commit, whose lockfile it checks too, so a publish that changes no packages waits for no job before
  the build, while hosts that build every push themselves run them first; `githubUpdateJobs({ lockfile })` checks it
  before installing anything and waits for the next night where it's out of date (`LOCKFILE_WAIT_STEP`, a step the
  GitHub backend's `lastRun()` takes for no update)) and `.gitlab-ci.yml` (`gitlabLockfileScript()`,
  `GITLAB_LOCKFILE_VARIABLES`), and Cloudflare Pages' generated setups. A test keeps the starters' text the same as
  these. Vercel sites have no workflow, so they get no installs yet.
- **Packages kept between builds:** the starters' GitHub Pages `build` unpacks a copy of `node_modules` where it finds
  one, rather than running `npm ci` (`packages-setup.ts`, text a test keeps the same). `packages.yml`
  (`githubPackagesWorkflow()`) makes it as an artifact, with `npm ci --ignore-scripts`, running none of the site's code,
  and `KEPT_PACKAGES_STEP` takes only one that a successful run of `packages.yml` made at a commit in the branch it
  builds (a branch name alone could be a tag's), by the hash of what it was installed from in its name
  (`PACKAGES_ARTIFACT`) and the digest GitHub recorded, never a cache, which any workflow on the branch can write to.
  Anything wrong falls back to `npm ci`, and `keep-packages` then starts `packages.yml` for the next build, since the
  pushes of the workflows' own token start none. Sites whose `.npmrc` lets install scripts run, or whose lockfile has
  packages in folders of their own, always run `npm ci`. Never keep anything a job that ran the site's code made, such
  as the built admin panel, this way.
- **Elsewhere:** the Updates screen warns about releases outside an installed plugin's range (`pluginsOutOfRange()`);
  `planSite({ plugins })` and `create-goodfellow --plugin` (`findPlugin()`, `pluginAsks()`) install them in new sites.
  Tests use `fakePlugins()` and `samplePluginFiles()` from `@goodfellow-cms/core/testing` (npm, jsDelivr, and its file
  lists), which `plugin-installs.spec.ts` routes the admin address test site's requests to.

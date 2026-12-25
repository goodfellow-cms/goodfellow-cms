# Tooling, CI, and Reviews

Detailed reference for CI jobs, Turborepo environment variables, dependency overrides, audit rules, fresh-site checks,
CodeRabbit, and Claude's review workflow. See [AGENTS.md](../AGENTS.md) for the everyday commands and
[e2e/AGENTS.md](../e2e/AGENTS.md) for end-to-end tests.

## CI, dependencies, and reviews

- **CI** runs these steps in Playwright's Docker image (`mcr.microsoft.com/playwright:v<version>-resolute` in
  `.github/workflows/ci.yml`), which has the browsers and their system packages, since downloading those from Ubuntu's
  mirror on every run took up to an hour. It has no jq, which GitHub's runners have and `review-status.test.ts` needs,
  so a step installs a pinned release, checked against its published SHA-256; running `pnpm test` on your own computer
  needs jq too, and that test says so rather than skipping. Its tag is `@playwright/test`'s version, so upgrade both
  together; a step before the end-to-end tests fails when the image lacks that version's browsers. A newer push to a
  pull request cancels its run (`concurrency`), never a run on `master`, which releases wait for, and the job stops
  after 60 minutes (`timeout-minutes`, about one and a half times a normal run), with the end-to-end tests' output
  streamed as they run (`--log-order=stream`), so a run stopped then still shows which test it was in. The release
  workflow installs an exact npm release, and the docs' upload wrangler from `.github/wrangler/`, neither of which
  Dependabot updates, so move them on by hand. The check job runs on GitHub's arm64 runners (`ubuntu-24.04-arm`), free
  for public repositories, where typecheck and the unit tests run faster than on x64 and the run takes about the same
  time each time, so its jq is the arm64 release; Playwright's image comes for both.
- **Environment:** Turborepo passes `NODE_EXTRA_CA_CERTS` through to tasks (`globalPassThroughEnv`), so builds behind a
  proxy that inspects TLS can still read Google Fonts' stylesheet for `fontPreloads()`, and `GOODFELLOW_CHECK_ALL` as
  part of every task's hash (`globalEnv`), so the builds and tests CI runs through it check every page rather than read
  a live site's record (see Site checks), and a build made without it is never used in its place. Unit tests also get
  `CI` and where Playwright's browsers are (`PLAYWRIGHT_BROWSERS_PATH`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE`), so the Claude
  connector's screenshot tests run in a real browser, which in CI they must find. Whether they find one isn't part of a
  task's hash, so `packages/mcp/turbo.json` never caches the connector's tests, which would otherwise keep a run that
  skipped them once a browser is there.
- **Overrides:** `pnpm-workspace.yaml`'s `overrides` leave out Puppeteer's browser downloader, which
  `@cloudflare/puppeteer` depends on but Workers never run, since it brings in packages with security advisories, and
  move packages with advisories to their fixed releases. Sites are installed with npm, which reads overrides only in
  their own `package.json`, so the ones they need are `SITE_OVERRIDES` (core's `updates.ts`, keep it in step with the
  workspace's, plus `@puckeditor/core`'s happy-dom, which Puck 0.24 asks for itself but a site going back to a release
  with Puck 0.23 needs), which `sitePackageJson()` adds to new sites and `update()` to older ones
  (`withSiteOverrides()`), leaving out the lockfile's copies of what an added override replaces, since npm keeps them
  otherwise. The Claude Desktop extension is zipped with `fflate` rather than Anthropic's `mcpb` tool for the same
  reason. They also pin what a dependency names by a dist-tag, which moves: Puck 0.24.3's `@puckeditor/cli` at `latest`,
  which no page, build, or admin panel runs, is the release that was `latest` when 0.24.3 was published, in both
  (`PUCK_CLI`, which a test keeps the same), and a Puck upgrade checks it again. `withSiteOverrides()` keeps every
  override a site has, but replaces a value an earlier release wrote, pins and ranges alike (`EARLIER_SITE_OVERRIDES`,
  where a release that changes an override puts the one before, and which a test requires beside every override,
  without today's value), and `update()` leaves out the lockfile's copies the overridden package, or anything it depends
  on, uses (`outdatedOverriddenCopies()`, resolving as Node.js does, so hoisted ones too, with what's inside them) where
  the override no longer takes their release. Check `pnpm audit` before adding a dependency, and a fresh site's
  `npm audit` when adding an override, for the ones sites need too.
- **Install scripts:** pnpm runs no package's install script unless `pnpm-workspace.yaml`'s `allowBuilds` names it
  `true`. esbuild and workerd, which wrangler brings, are named `false`, since their programs come as packages for each
  platform; a package added later whose install script is needed goes there as `true`, with why.
- **Audit:** CI's `audit` job runs `pnpm audit` on every pull request and push, in a job of its own so a new advisory
  doesn't hide the other checks. Fix an advisory with an override to its fixed release; only where there's none, list it
  in `auditConfig.ignoreGhsas` with why it can't reach sites, editors, or visitors. Neither `pnpm audit` nor any job
  reads the repository's npm lockfiles, `.github/wrangler/` and the sign-in service's `packages/worker/deploy/`. Only
  Dependabot's security alerts, from GitHub's dependency graph, cover them (`dependabot.yml` updates only actions).
  Each `package.json` takes the `SITE_OVERRIDES` for the packages it installs (miniflare's ws, which wrangler brings),
  which `updates.test.ts` checks against its lockfile. Anything else is a manual step: run `npm audit
  --package-lock-only` in both folders when moving wrangler on, and when a Dependabot alert names either lockfile.
- **Fresh sites:** `.github/workflows/fresh-site.yml` makes a full-stack site with this commit's create-goodfellow, as
  `npm create goodfellow -- --server cloudflare` does, which installs with npm and no lockfile, so it takes what the
  company example names by a range, and everything below what it names exactly, at today's newest releases, where the
  other jobs use the workspace's lockfile; then it runs the site's tests, typecheck, and build, on Node 22 and 24. It
  runs each night, since a new release elsewhere can break new sites with no change here, and on pull requests that
  change what such a site is made from (the company example, create-goodfellow, and core's `server-setup.ts`,
  `site-setup.ts`, and `updates.ts`). Its Goodfellow packages come from npm at the workspace's versions, as new sites'
  do, so a pull request is tested against the published release's code, and it fails between a release's version bump
  being merged and the release being published, and on a Puck upgrade, which the release's exact peer ranges refuse
  until it's out. The `no-fresh-site` label, which release pull requests get, skips it: its jobs run with every step
  skipped, so `company (22)` and `company (24)` pass in place of their failures (a job skipped whole reports as
  `company` and leaves theirs red), while other labels' events, and any label's on a closed pull request, run nothing
  and cancel nothing; `fresh-site-workflow.test.ts` works out its conditions. While it's on, every push is skipped, an
  accepted trade-off: a warning on the checks says so each time, the nightly run still makes the site, and the label
  comes off once the release it waits for is out. It saves and restores no package cache (`package-manager-cache:
  false`), since the code it runs is nobody's choice and master's workflows share the cache; the release's publish job
  and the docs' build restore none either, so what's published and deployed is installed from the lockfile alone.
- **Code review:** CodeRabbit reviews pull requests (free for public repositories), set up in `.coderabbit.yaml`. It
  reads `AGENTS.md` (and `CLAUDE.md`) as its guidelines by itself, so rules belong there, not in `.coderabbit.yaml`; the
  config only keeps its reviews short, leaves out files written by tools (lockfiles, changelogs, `google-fonts.ts`,
  `icons.ts`, the shadcn snapshot) and linters that repeat Biome, and adds a few path instructions, such as sites'
  workflows naming actions by their major version on purpose; it also skips pull requests labelled `no-coderabbit`
  (`auto_review.labels`), so a push to one never spends the hour's review. A file a tool starts writing goes in its
  `path_filters`. Its findings are claims to check, like any reviewer's; `@coderabbitai configuration` on a pull request
  shows the settings it read. Its own check ends neutral when it's rate limited, which looks like a pass in the list of
  pull requests, so `.github/workflows/review-status.yml` sets a commit status, "CodeRabbit reviewed", that fails until
  CodeRabbit's check on the head commit ends in success (`@coderabbitai review` asks again), then while its review of
  the head commit lists findings outside the diff ("Outside diff range comments", which open no threads, so a newer
  commit's review clears them, as Claude's findings outside the change are cleared; counted from whichever of its
  reviews of the commit lists the most, since its replies in threads are reviews too, and never its nitpicks or
  duplicates, which are optional or already have threads), and then until every review thread CodeRabbit started is
  resolved, outdated ones included (CodeRabbit's own automatic approvals give a review, not a check), and passes drafts,
  Dependabot's pull requests, and ones labelled `no-coderabbit`, such as those over its file limit and release pull
  requests, which change only versions and changelogs from changesets it has already reviewed. GitHub starts no workflow
  when a thread is resolved, so a schedule checks open pull requests every ten minutes, setting a status only when it
  changes. A pull request's own events only ask for a run (its `ask` job, which starts one on the default branch with
  `workflow_dispatch`, trying three times and never failing, since a later scheduled run sets the statuses anyway),
  since GitHub cancels all but the newest run waiting in the status job's group, and a cancelled run of a pull request's
  event would stay failing among its checks, as on Dependabot's, which it opens and labels at once. That costs a second
  runner for a few seconds on each event, an accepted trade, since a burst asks for runs GitHub mostly drops. It reads
  the pull request through GitHub's API and runs none of its code; its statuses are set by runs that
  `workflow_dispatch`, `schedule`, and `check_run` start, which run the workflow as the default branch has it, and a
  pull request's own events start only the `ask` job, through `pull_request`, never `pull_request_target`, which GitHub
  blocks in public repositories from December 2, 2026, and only for branches of this repository (Dependabot's included,
  whose read-only token the job's `permissions` raise), since a fork's token can't start a run: forks' pull requests
  wait for the schedule. It isn't a required check.
- **Claude's review:** Claude Code's `/code-review` reviews pull requests too, through Anthropic's Claude Code action
  (`.github/workflows/claude-review.yml`), on the subscription of whoever made the `CLAUDE_CODE_OAUTH_TOKEN` secret with
  `claude setup-token`; without the secret it does nothing. CI's `claude-review` job calls it once every other job has
  passed, so it never reads code that's about to change to fix CI, and only the first time on a pull request that's
  ready for review, after which the pull request is labelled `claude-reviewed`; CI runs again when a draft is marked
  ready. A comment whose first line is `/claude-review`, in any case, asks again (`/claude-review high` at that level,
  for that review only), as does adding the `claude-review` label (the workflow takes it off afterwards); adding
  `claude-review:low`, `:high`, or `:xhigh` asks at that level, which then holds for every review of the pull request
  (the one added last, where several are on it), `medium` otherwise, taking off any other level label;
  `no-claude-review` skips CI's review. Every review runs the pull request's own copy of the workflow, which gets the
  repository's secrets only for a branch of this repository, whose authors can already push: a label's run is the pull
  request's own (`pull_request`), and a comment's run (`.github/workflows/claude-review-request.yml`, on
  `issue_comment`, the main branch's, with its secrets) only checks the request (the first line, the commenter's
  permission, a pull request from a branch here) and starts the pull request's own copy with `workflow_dispatch` on its
  branch, never checking out its code, in a file of its own so that `claude-review.yml`, which checks code out, has no
  comment trigger; a dispatch reviews only with the copy on the pull request's own branch, and the review step lets that
  dispatch's `github-actions[bot]` start it (`allowed_bots`, for dispatches only). Only someone who can push starts a
  review, since each uses the subscription, and only an exact `claude-review` or level label does (a level is one whole
  word). Claude runs in a job with only what reading needs (`review`), reading files only in the checkout (never
  `/proc`, `/sys`, `/dev`, or Claude Code's settings) and running git through a `git` the job puts first on its `PATH`
  (`Keep git to reading`), which gives Claude Code's own commands (marked by `CLAUDECODE`) only diff, log, show, and
  blame, so none prints git's config, where the action can keep the job's token, refuses options that write files or
  read outside the repository or in its `.git` folder, shortened ones too, runs only in the checkout's own repository
  with only its config (never the system's or the user's) and pathspecs taken as written (`GIT_LITERAL_PATHSPECS`, so
  magic such as `:(top)` can't name a file elsewhere), and turns off the programs that config could start there
  (fsmonitor, gpg, external diffs, textconv and the pager; the checkout's config names no filter drivers), with links
  leading outside the checkout or into `.git` taken out of it first and `Read(./.git/**)` denied, which
  `claude-review.test.ts` tries; it answers with its findings as structured output (`--json-schema`: each one's file,
  line, and text), with anything shaped like a token withheld (`Withhold anything like a token`, which reads them from
  the action's execution file, not through `env:`, which the runner writes into the job's log), which `finish` posts on
  those lines of the pull request it chose, or on the file where the line isn't part of the change, so every way a
  review starts publishes the same way; apart from choosing and announcing the review (`choose`, which reviews only the
  commit whose CI passed when CI starts it) and reporting, labelling, and refreshing the status (`finish`, which keeps
  only the level label added last of those on the pull request, read from its history, so reviews ending in any order
  leave the same one, leaving any request label someone added again since it read that history, and takes back the
  comment of a CI review that turned out unneeded: `review` checks again, once its turn comes, that no review ran
  meanwhile, either labelling the pull request or, with a comment posted before this one's, still `reviewing`, since its
  `finish` labels the pull request only after the slot is free); every step that could fail is caught
  (`continue-on-error`), in `choose` too, so a review never fails CI. It asks for the code-review skill in words rather
  than as the slash command, since a slash command's skill ends the session before Claude can return the findings, and
  allows the `Skill` tool. It leaves out findings about the wording of comments, docs, changelogs, and messages unless
  what they say is untrue, since every finding's thread must be resolved before the status passes, and those were most
  of them. It runs Opus at Claude Code's default effort, with tools to run git alone (never `gh`, whose `--jq` reads its
  environment), in an environment without the Claude token (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`, whose sandbox needs
  bubblewrap and socat, which the step before installs and tries), never to edit or run its code, reading the change at
  the commit it chose (`git diff` from its merge base with the branch it's merged into), never the pull request's live
  diff, which may have moved on while it waited, and only the runner's own settings (`--setting-sources user`), never
  the checkout's `.claude/` settings, whose hooks would run the pull request's commands, and never on pull requests from
  forks, whose runs get no secrets. Each review keeps one comment up to date, marked `<!-- claude-review sha=…
  outcome=reviewing|reviewed|noted|failed|replaced -->`: that it's reviewing a commit, then that it found nothing, or
  findings no comment on the change could hold (`noted`, listed in it: lines outside the change, and apart from those
  any GitHub didn't take after one more try, with a note that `no-claude-review` passes the status where they don't
  apply; a comment past GitHub's length limit is cut short, the run's summary keeping all of it), or why it couldn't
  (including a review that gave no findings to post, and a comment's request GitHub didn't start, which
  `claude-review-request.yml` marks `failed` too), or that GitHub dropped it while it waited (`replaced`: reviews of one
  pull request run one at a time, and GitHub keeps only the newest waiting one, so the comment says to ask again, and
  the status passes over it); CI's review, once its turn comes, skips itself only where one that ran meanwhile
  succeeded, waiting up to ten minutes for an earlier one's finish to say how it went, so one that failed never takes
  the next with it, with the tokens it used, any tool Claude Code refused it (by name only), and Claude Code's estimate
  of their cost at API prices, which is how its share of the plan's usage is followed, since the plan's usage page
  doesn't break it down. A review never fails CI; `.github/workflows/review-status.yml` reads the latest of those
  comments and sets the "Claude reviewed" status, which carries the review's result to later commits, naming the commit
  reviewed: it fails while the review couldn't run or didn't finish (one still `reviewing` after two hours) or listed
  findings in its comment (`noted`), and then until every review thread Claude (`github-actions`) started is resolved,
  pending until the first review, and passing drafts, Dependabot's and other bots' pull requests until one is reviewed
  (Claude Code's action doesn't run for a bot, so CI's review skips a run a bot started, and `/claude-review` still
  asks, after which its result counts as any other's), forks' and ones labelled `no-claude-review`; it reads each open
  pull request once, from the list, and stops after ten minutes rather than holding its group. Each run of that workflow
  picks at most `MAX_PULL_REQUESTS` open pull requests: those its event names (the `ask` job, and Claude's review once
  it ends, pass their pull request's number on), then branches here, then forks, for which it always keeps up to a
  quarter of the places. Where there are more than fit, it takes them from a starting point drawn anew every ten minutes
  from a hash of the time, so an unnamed one has no set time by which it's checked. Any other at the same head commit as
  one it picked is checked too, since they share a status. "Claude reviewed" isn't a required check. Its findings are
  claims to check, like CodeRabbit's.

## Review rounds

CodeRabbit reviews one push an hour for each pull request author in this repository. It's a rolling allowance that
counts pushes, not commits, and each `@coderabbitai review` uses it too, so every extra round costs about an hour. A
first review's findings are usually spread across many files and fixed in one round; long reviews come from one fix that
is patched again and again, each patch adding a new mechanism with failures of its own for the next review to find.
These rules keep that from happening.

- **Scope is fixed once review starts.** Add no unrelated change to a pull request in review: no dependency update,
  other fix, or merge of another branch (merging `master` to keep up is fine). Each one is new code for the next review
  and can cost a round of its own. Open another pull request instead.
- **Stop patching after the second mechanism.** If fixing a finding needs a second new mechanism on top of the first (a
  lock and then its renewal, a marker and then recovery when writing it fails), stop. Look for a design that removes
  the whole class of failure, such as state that becomes useless instead of state that has to be cleaned up, or move
  that fix to a pull request of its own so it doesn't hold up the rest. A problem that the pull request itself
  introduces can wait for a later one only if the next rule would let you accept it: otherwise fix it here, or take out
  the change that brought it.
- **Fix by severity, not by likelihood.** Security and privacy findings, and ones that lose or corrupt data, get a real
  fix however unlikely they are. For other functionality, a finding that needs two independent failures at once or an
  unusual delay (a full browser storage and an aborted transaction, a response slower than a lock's lifetime) can be
  accepted instead: say what happens and why it's accepted in a comment by the code (and the docs, if users could see
  it), reply in the thread, and resolve it. A finding outside the diff has no thread, so that comment by the code is
  its whole answer. CodeRabbit's "Major" or "Critical" label alone doesn't make a finding a security one, nor does
  "Minor" make it safe to accept.
- **Check that each test catches its bug.** A test that "fails before the fix" can fail for the wrong reason, or not
  reach the fixed code at all. Undo the fix and confirm the test fails at the step the fix changed, not earlier in a
  mock or setup; avoid wall-clock timing (use fake timers).
- **One push per round.** Answer every finding, nitpicks and outside-the-diff ones included, then push the round's fixes
  together. CodeRabbit pauses its automatic reviews after a number of reviewed pushes
  (`reviews.auto_review.auto_pause_after_reviewed_commits`); `@coderabbitai review` asks again.

## Local setup and conventions

- **Installing pnpm and workspace packages:** get pnpm with `npm install -g pnpm@12`. Any pnpm from 11 on switches to
  the version `packageManager` names by itself, downloading it first; Corepack can't run pnpm 12, so turn its shim off
  (`corepack disable pnpm`) if it's on. The starters and examples use the workspace's own packages (`workspace:*`), so
  run `pnpm install` from the repo root; `npm install` inside them fails.
- **Vitest timeouts:** every package's `vitest.config.ts` uses `vitest.shared.ts` at the root, which gives tests 30
  seconds and hooks 60, since Vitest's own 5 and 10 are too short on Windows while every package's tests run at once. A
  new package's tests use it too; tests that run git or Node processes set longer ones of their own.
- **Next.js builds:** `pnpm build` runs `next build` for `templates/next`, which writes `out/`. `next dev` and
  `next build` may rewrite its `tsconfig.json`; commit what they write. `@goodfellow-cms/next` embeds the theme's CSS
  and Tailwind for the browser as text (`scripts/embed.mjs`, into the ignored `src/generated/`), since Next.js can't
  import them as text.
- **Issues and pull requests:** `.github/ISSUE_TEMPLATE/` has forms for bug reports and feature requests,
  `.github/pull_request_template.md` is the checklist pull requests start from, `SECURITY.md` says how to report
  security problems privately, and `CONTRIBUTING.md` sends contributors to `AGENTS.md`; keep `CONTRIBUTING.md` short.
  When a new part of Goodfellow arrives, add it to the bug form's "Where is the problem?" list.
- **Lists and punctuation:** English uses the Oxford comma everywhere: the admin panel's strings, the docs, READMEs,
  agent docs, comments, what programs print, commit messages, and changesets ("pages, items, and media"; "GitHub,
  GitLab, or Bitbucket"). Code that writes a list for people does too (`a, b, c, and 2 more`, and a comma only from
  three items). Translations follow their own language's rules: Spanish never puts a comma before "y" or "o". Leave text
  that must match something outside Goodfellow as it is, such as another program's messages, WordPress's labels, Puck's
  own English, and past changelogs.
- **Pull request splitting:** when splitting a change over 100 files (such as wording across the repository) into
  separate pull requests that each pass CI, keep each file with the tests that look for its words, and keep files that a
  test requires to match together (the starters, the example, and the setup files core writes for them). Give each part
  its own changeset when it touches published packages.
- **Docs and README:** update `docs/content/collections/docs/` in the same change when user-visible behavior changes.
  Keep `README.md` short (what Goodfellow is and how it works, with everything else in the docs or agent docs). Docs
  pages are Markdown items (see `docs/README.md`); a test checks they're in canonical form and that every link between
  them, heading links included, goes somewhere.
- **Naming:** use **Goodfellow CMS** where search engines and package registries look (the docs site's name and title
  template, the docs home page's title, heading text, and opening sentence, the README's first line, packages' npm
  descriptions, the Claude Desktop extension's name, and structured data, with `alternateName` Goodfellow). Everywhere
  else—the admin panel, its string table, and running text—it's Goodfellow; package and command names (`goodfellow`,
  `create-goodfellow`, `@goodfellow-cms/*`) and the logo stay Goodfellow.

## Modern Web Guidance

[Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance) is the Google Chrome team's set of guides
to building for the web, made for coding agents. Goodfellow's blocks, themes, and admin panel follow it, so every
front-end change (HTML, CSS, or code that runs in the browser, in a block, a theme, the admin panel, or a starter) is
checked against it.

- **With the skill:** use `modern-web-guidance`. `npx modern-web-guidance@latest install` installs it for most agents.
  In Claude Code, run `claude plugin marketplace add GoogleChrome/modern-web-guidance`, then
  `claude plugin install modern-web-guidance@googlechrome`.
- **Without it:** `npx -y modern-web-guidance@latest search "<what you're making>"` finds guides,
  `npx -y modern-web-guidance@latest list` lists them all, and `npx -y modern-web-guidance@latest retrieve "<id>"`
  prints one (several ids go together, with commas). Read the guide before writing the code, and check the finished
  change against it before pushing.
- **Which browsers:** where a guide's feature isn't Baseline Widely available, follow the fallback the guide gives.
- **Where they disagree:** this repository's architecture rules come first, such as built-in blocks sending visitors no
  React. Say in the pull request which part of a guide a change leaves out, and why.

## Releases

- **Changesets:** any change to a published package needs one (`pnpm changeset`). Every package in `packages/` is in one
  `fixed` group, so they're released together with the same version; a new package goes in that group, and its first
  version is published from a maintainer's computer, since trusted publishing needs the package to exist on npm
  (RELEASING.md's "Adding a package"). Releases are made as RELEASING.md describes: `pnpm release:version` bumps the
  versions in a pull request, labelled `no-coderabbit` since it changes only versions and changelogs and `no-fresh-site`
  since its version isn't on npm yet, and once it's merged and CI passes on `master`, `.github/workflows/release.yml`
  runs `scripts/release.mjs publish --ci`, which stages what npm doesn't have yet, only from the commit that set the
  version (`releaseCommit()`), so a later commit's run can't stage the release with code its tags don't describe (packed
  with `pnpm pack`, so `workspace:*` becomes the version, then staged with `npm stage publish`, which its trusted
  publishers are limited to). A maintainer approves the staged versions with two-factor authentication (`pnpm
  release:staged` and `pnpm release:approve`), while the workflow waits for them (`release.mjs wait`), then tags the
  release (`release.mjs tag`) and deploys the docs.

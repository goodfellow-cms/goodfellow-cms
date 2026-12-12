# Bitbucket Backend (`@goodfellow-cms/bitbucket`)

Package guidance for `@goodfellow-cms/bitbucket`. See [AGENTS.md](../../AGENTS.md) for repo-wide rules and
[architecture/backends.md](../../architecture/backends.md) for shared backend contracts.

## Bitbucket

- **What it is:** `@goodfellow-cms/bitbucket` is the third backend, for Bitbucket Cloud, through its REST API 2.0, which
  answers browsers' requests (`access-control-allow-origin: *`). Bitbucket's own static websites have one address for
  each workspace and no domains, and Cloudflare Pages doesn't build from Bitbucket, so its sites are hosted on Vercel
  only (`hostsFor("bitbucket")`), and the setup page doesn't offer it; `create-goodfellow --bitbucket` does, content
  repositories included. The sign-in worker isn't offered for it; the Claude connector signs in with a Bitbucket OAuth
  consumer (see Claude connector).
- **Sign-in:** a repository access token (Bearer, which can't read `/user`, so sign-in reads the repository first), an
  Atlassian API token pasted as `email:token` (Basic, `credentialsFrom()`), or Bitbucket's OAuth implicit grant with the
  config's `clientId`, since its token endpoint needs a client secret: the token comes back in the address's fragment,
  lasts about two hours, and can't be renewed, so editors sign in again. Permission comes from
  `/user/workspaces/{ws}/permissions/repositories`. The owner token (an access token with Admin) is kept in memory only.
- **Publishing:** `POST /src` with every file in one multipart form, with `parents` and `branch`, which Bitbucket
  refuses with 409 when the branch has moved (`ConflictError`). Browsers can't read its `Location` header, so the new
  commit is found among the branch's commits by parent and message (`commitAfter()`). Reads are pinned to a commit,
  listings come from `src/{commit}/{dir}/?max_depth=10`, and cached text is carried to a newer revision for the paths
  its diffstat says didn't change.
- **Pipelines:** `bitbucketPipelines()` (core's `bitbucket-setup.ts`, written by `planSite()` as `BITBUCKET_PIPELINES`)
  has a `main` branch step that writes `package-lock.json` only when `package.json` changed (a `changesets` condition,
  so publishing uses no build minutes), committing it for a step after it to publish, and custom pipelines
  (`BITBUCKET_PIPELINE_NAMES`): `update` (the nightly check and update, `GOODFELLOW_UPDATE` and `GOODFELLOW_REBUILD`),
  `scheduled` (only the deploy hook, with no clone, so it takes seconds) and `plugin-task`, each asking Vercel to
  rebuild through `VERCEL_DEPLOY_HOOK` when there's nothing new for it to build. Schedules can't be written in the file:
  `bitbucketUpdates().enable()` turns Pipelines on and adds the nightly schedule (`BITBUCKET_SCHEDULES`, seven-field
  cron), since the free plan has 50 build minutes a month; scheduled changes get one-off schedules of their own (see
  Scheduled publishing). Every step gets every repository variable, which the docs say, but the steps that run the
  site's code declare `BITBUCKET_READ_ONLY` (`auth.system.scopes` of `read:git:bitbucket` alone), so their token can't
  push: the lockfile and update steps leave their commits as `PUBLISH_PATCH`, which a step with `BITBUCKET_PUBLISHES`
  that runs none of the site's code checks with `UPDATE_CHECK`, writes the lockfile as `publish-update` does (the
  lockfile step's with `writtenFirst`), and pushes (`publishStep()`, which also asks Vercel to rebuild where the update
  step's `BUILD_DECISION` says so and nothing was published), and a plugin task's answer is
  pushed by a step of its own. `bitbucketUpdates().setup()` takes `update --commit` and, from older setups,
  `update --publish`.
- **Editors:** Bitbucket gives permissions only to people already in the repository's workspace, so
  `SiteEditors.membersOnly` is set and inviting finds them there (by account id or nickname before display name, which
  members choose themselves, refusing a name more than one member answers to as `EditorsError` `ambiguous`,
  `memberNamed()`; or by email address for workspace admins) before giving them Write or Admin. Seeing everyone's
  permissions needs Admin; without it the list shows only the person signed in, and the screen asks for an owner token.
- **Deploy status** reads the commit's statuses, leaving out Bitbucket's own pipelines' (`bitbucket.org` addresses), so
  it follows Vercel's.
- **Tests:** `fakeBitbucket()` from `@goodfellow-cms/bitbucket/testing`, on `FakeRepo`, fakes tokens, OAuth (the
  implicit grant, and the code grant for consumers with a `secret`), `src`, commits, diffstat, branches and merge bases,
  pull requests, permissions and workspace members, and Pipelines, its schedules and variables, running tasks as the
  pipeline would. `bitbucket.spec.ts` runs a production build of the starter configured for it (`e2e/.site-bitbucket`).

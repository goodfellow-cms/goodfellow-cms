# Releasing

Goodfellow's packages are released together, with one version number: every package in `packages/` is in one `fixed` group in `.changeset/config.json`, so a release publishes all of them, changed or not. The changes since the last release are the changesets in `.changeset/`.

## Every release

1. On an up-to-date `master`, make a branch and turn the changesets into changelogs and versions:

   ```sh
   git switch master && git pull
   git switch -c release
   pnpm release:version
   ```

   This runs `changeset version`, which bumps every package to the new version, adds the changesets to each package's `CHANGELOG.md` and deletes them. Read the changelogs, then commit (for example "Release 0.2.0"), push and open a pull request. Label it `no-coderabbit`: it changes only versions and changelogs, written from changesets CodeRabbit has already reviewed, so a review would only spend the repository's hourly review on it, and the label passes the "CodeRabbit reviewed" status. Label it `no-fresh-site` too: the Fresh site check installs Goodfellow's packages from npm at the new version, which isn't published until the pull request is merged, so it can only fail there. It skips every push while it's on, so take it off a pull request other than a release's once the release it waits for is out.

2. Merge it once CI passes. When CI then passes on `master`, the **Release** workflow (`.github/workflows/release.yml`):
   - stages every package npm doesn't have at the new version, with provenance. A staged version isn't published yet: nobody can install it until a maintainer approves it;
   - waits up to 5 hours for the approvals, checking npm every minute;
   - tags the release once every package is on npm: `v0.2.0`, and `<package>@0.2.0` for each package, as Changesets would;
   - deploys the docs site from the same commit (`.github/workflows/docs.yml`), so the docs describe the version on npm.

   Other changes to `master` don't change the versions, so the workflow finds nothing to publish and stops.

3. Approve the staged versions from your computer, with npm 11.15 or later (`npm install --global npm@11`) and signed in to npm (`npm login`):

   ```sh
   pnpm release:staged    # lists the versions waiting for approval
   pnpm release:approve   # shows them, asks, then approves each one
   ```

   Each staged version is listed with its digest, as npm gives it; the Release run that staged it lists the digest of each file it built, on its page, so compare them before approving. Approving publishes the packages, each after the packages it depends on. npm asks for your two-factor code or a browser sign-in for each one; `pnpm release:approve --otp 123456` gives it the code instead, while the code is still valid. If several versions are waiting, choose one with `--version 0.2.0`. To throw away a staged version instead, run `npm stage reject <id>` with the id `pnpm release:staged` shows.

Each Release run is for one commit: the one CI passed on, or master as it is when you start it from the Actions tab, which waits until CI has passed there. **Re-running** a run releases that run's own commit, so after merging the version pull request, re-running the run from before the merge says its version is already on npm; the merge's own run starts once CI passes on it. Each run's page says which commit it was for, and what it did.

If you approve after the workflow has stopped waiting, run the Release workflow again from the Actions tab: it finds every package on npm, tags the release, and deploys the docs. However far master has moved on, the tags go on the commit where the release's version was set (the version pull request's merge), and the docs are built from it, so both describe what was published. If staging fails partway, re-run that run (**Re-run failed jobs**); GitHub only re-runs a run that has finished, so if it's still waiting for approval, cancel it first. Only the commit that set the release's version stages it: any other commit's run, whether a later commit's own run once CI passes on it or one started from the Actions tab, stages nothing and says which commit's run to re-run, so a release always holds the code its tags and changelog describe. In the run you re-run, versions already on npm are skipped, and so are versions an earlier run staged, where npm lists them to the workflow; where it doesn't, npm won't stage them twice, so that step fails again for them, but the workflow still waits for their approval. A package whose provenance Sigstore's transparency log refuses as a duplicate (`TLOG_CREATE_ENTRY_ERROR`, which happens when the log is slow to answer npm) is staged again, up to three times, before the step gives up on it, since nothing was staged.

## Publishing from your computer

`pnpm release:publish` does the same as the workflow from your computer, except that it publishes straight away, since you approve with your own two-factor code: it checks that you're on GitHub's latest `master` with nothing uncommitted and signed in to npm (`npm login`), runs lint, typecheck, tests, and the build, shows what it will publish and asks before publishing. npm asks for a one-time code or a browser sign-in itself if your account needs one. `pnpm release:publish --dry-run` shows what would happen without publishing or tagging.

Afterwards, run **Deploy docs** in the Actions tab to update the docs site.

## Adding a package

A new published package goes in `.changeset/config.json`'s `fixed` group, so it shares every other package's version. Its first release can't come from the workflow: npm sets up trusted publishing in a package's settings, so the package has to exist on npm first, and the workflow stops with a message saying so. When it does:

1. On your computer, on GitHub's latest `master`, run `pnpm release:publish`. It publishes only the packages npm doesn't have at this version, which is just the new one.
2. Give the new package a trusted publisher as in [Setting up](#setting-up-once), with `npm trust github <package> --file release.yml --repo goodfellow-cms/goodfellow-cms --allow-stage-publish --yes`, and add it to the list there.
3. Run the **Release** workflow again from the Actions tab. npm now has every package, so it tags the release and deploys the docs.

`@goodfellow-cms/mcp` was added this way in 0.2.0, and `@goodfellow-cms/bitbucket` will be in its first release.

## The docs between releases

The docs site changes only with a release. To publish a fix to the docs sooner, run **Deploy docs** in the Actions tab with `master` as the version; leave the version empty to rebuild the latest release.

## Setting up (once)

1. **npm:** create the free organization `goodfellow-cms` at <https://www.npmjs.com/org/create>, so the `@goodfellow-cms` packages can be published. `goodfellow` and `create-goodfellow` aren't in the organization, but whoever publishes them first owns them.
2. **How the Release workflow signs in to npm.** By trusted publishing, with no secret: npm sets it up in each package's settings, so each package has to exist first. Make the first release from your computer (merge the version pull request as usual: the workflow will fail at publishing, then run `pnpm release:publish`). Then, shortly before the next release, give each of the 15 packages a trusted publisher that may only stage versions, with npm 11.15 or later:

   ```sh
   for pkg in @goodfellow-cms/admin @goodfellow-cms/ai @goodfellow-cms/bitbucket @goodfellow-cms/blocks @goodfellow-cms/broker \
     @goodfellow-cms/core @goodfellow-cms/expo @goodfellow-cms/github @goodfellow-cms/gitlab @goodfellow-cms/mcp @goodfellow-cms/next \
     @goodfellow-cms/react @goodfellow-cms/registry goodfellow create-goodfellow; do
     npm trust github "$pkg" --file release.yml --repo goodfellow-cms/goodfellow-cms --allow-stage-publish --yes
   done
   ```

   `--allow-stage-publish` without `--allow-publish` means npm refuses `npm publish` from the workflow, so nothing reaches npm without a maintainer's approval. A package has only one trusted publisher: to replace one, such as one added for the repository's earlier owner, `chartung17` (npm matches the owner exactly), find its id with `npm trust list <package>` and remove it with `npm trust revoke --id <id> <package>` first. npm drops a trusted publisher that hasn't published within 2 days of being added. Once it works, npm recommends "Require two-factor authentication and disallow tokens" under each package's Settings → Publishing access.
3. **Make the repository public** (Settings → General → Danger Zone). npm's provenance needs it to be.
4. **The docs site** is at <https://goodfellowcms.com/>, on Cloudflare Pages, which `docs.yml` uploads it to:
   1. In Cloudflare's dashboard, under **Workers & Pages → Create → Pages → Use direct upload**, make a project named `goodfellowcms` (another name goes in the repository's **Actions variable** `DOCS_PAGES_PROJECT`). Under the project's **Custom domains**, add `goodfellowcms.com`, and `www.goodfellowcms.com` if you want it, with a redirect rule sending it to `goodfellowcms.com`.
   2. Make an API token under **My Profile → API Tokens → Create Token → Custom token**, with only **Account → Cloudflare Pages → Edit**, for that account. In the repository's **Settings → Environments**, make an environment named `cloudflare-pages`, limited to the `master` branch, which every deploy runs from, with the secrets `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (the account's ID, shown on the dashboard's **Workers & Pages** page).
   3. In the repository's **Settings → Pages**, keep **Source** as **GitHub Actions**: the docs used to be at <https://goodfellow-cms.github.io/goodfellow-cms/>, which keeps two pages, a home page and a 404 page, sending people to the same page at goodfellowcms.com. GitHub Pages keeps serving them, so `docs.yml` publishes them again only when it's run from the Actions tab with **old address** checked. The organization's own `goodfellow-cms.github.io` repository, which used to hold the domain's `robots.txt` and `llms.txt`, does the same for <https://goodfellow-cms.github.io/>.
5. **The demo site** is at <https://demo.goodfellowcms.com/admin/>, a Cloudflare Pages project of its own, which `docs.yml` uploads it to with the same token as the docs:
   1. In Cloudflare's dashboard, make a second project as you made the docs', with **Use direct upload**, named `goodfellowcms-demo` (another name goes in the repository's **Actions variable** `DEMO_PAGES_PROJECT`).
   2. Under that project's **Custom domains**, add `demo.goodfellowcms.com`.
   3. Wait for the hourly check, which finds no demo there and uploads it, or run **Deploy docs** in the Actions tab. Until the project has its domain, runs end in an error that says what's missing: the hourly check leaves the live docs as they are, and a release's docs are uploaded without waiting for the demo.

   The demo used to be at `https://goodfellowcms.com/demo/`, and `docs.yml` adds redirects from there to every version of the docs it uploads. It builds the demo from the release's create-goodfellow with the published packages (`docs/scripts/demo.mjs`). `docs.yml` checks every hour and builds it again once its dates change (its `goodfellow-build.json`'s `currentUntil`, at midnight in the parish's time zone), so its dates stay current and it picks up plugins' new releases; those runs reuse the docs an earlier run built from the same commit and build only the demo, unless those docs' own `currentUntil` has passed, when they build the docs again too.
6. **"Sign in with GitLab" on the setup page** (optional; without it, GitLab users paste a token): on gitlab.com, under **Edit profile → Applications** (or a group's **Settings → Applications**), add an application named Goodfellow, with the redirect URI `https://goodfellowcms.com/new-site/create/`, the setup page's second step, where people sign in, **Confidential** unchecked and the scope `api`. Put its **Application ID** (not the secret, which it doesn't need) in the Site setup block's `gitlabClientId` in `docs/content/pages/new-site/create.json`; it's public by design. (Done: Goodfellow's application is set there. Its first redirect URI was the first step's address, `…/new-site/`, before the page had two steps: keep it, so the published docs keep working until they're deployed with two steps, and add the new one on a line of its own.)

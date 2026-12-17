---
version: 1
title: Keeping a site up to date
description: How sites install Goodfellow's fixes and rebuild overnight only when something changed, how owners choose newer releases and rebuild now, and how to go back if an update breaks something.
section: owners
order: 5
---

Goodfellow gets fixes and new releases. Sites made from a starter install fixes on their own overnight, and only once they've checked that the site still builds with them. **Site Settings → Updates** in the admin panel shows the site's release, what it can update to, how the last update went, and when the site rebuilds overnight.

## Rebuilding overnight

Free plans count build minutes and builds, so each night the site is rebuilt only when visitors would see something new. A short check, `goodfellow nightly`, rebuilds it when:

- Goodfellow has fixes the site's settings allow, which it installs first, as below;
- something the site shows by today's date has changed since it was built: an event's next date, a calendar's upcoming events, or the day marked as today on a calendar shown a month at a time, a list of what's coming up, or a page scheduled to be shown or hidden. A calendar that shows [another calendar's events](/docs/calendars#calendars-kept-elsewhere) counts as changed every night, since its changes can't be known ahead, as does a [News feed](/docs/add-blocks) block;
- the live site isn't the newest build, such as after one that didn't work, or the check can't tell, because the live site can't be read.

Every build writes `goodfellow-build.json` beside the site, saying what it was built from and when what it shows next changes, which is how the check knows. On GitHub, the [hourly check for scheduled changes](/docs/scheduling) also rebuilds the site the first hour after that time, so dates go current within the hour.

**Rebuilding overnight** on the Updates screen lets owners choose:

- **Only when something changed**, the default.
- **Every night**, as sites did before.
- **Never**, which saves the most, but what the site shows by today's date goes out of date, and fixes aren't installed on their own. Publishing still rebuilds the site, and so does **Rebuild now**.

On GitHub the choice is kept in a repository variable, `GOODFELLOW_NIGHTLY`, which the workflow's jobs read before they start, so a night that's off uses no minutes; changing it needs an owner's sign-in or owner token, which the screen asks for. On GitLab, **Never** turns the nightly pipeline schedule off, and **Every night** gives it the `GOODFELLOW_NIGHTLY` variable. On Bitbucket, **Never** turns the nightly pipeline schedule off, and **Every night** sets the `GOODFELLOW_NIGHTLY` repository variable. GitLab Pages needs a pages job to publish something, so on nights with nothing new the job publishes the live site's files again rather than building it.

## Rebuild now

Owners can rebuild the site from the Updates screen without publishing anything, with **Rebuild now**: for a site that doesn't rebuild overnight, to catch up with another calendar's events, or after a rebuild that didn't work. The admin panel follows it as it follows a publish. On GitHub it runs the site's workflow, which needs an owner's sign-in or owner token; on GitLab it starts a pipeline with `GOODFELLOW_REBUILD` set, which only builds the site. On Bitbucket it runs the `update` pipeline with `GOODFELLOW_REBUILD` set. Sites on Cloudflare Pages and Netlify, and sites on Bitbucket, which Vercel builds, rebuild through their deploy or build hook, from the same workflow or pipeline.

## How updates work

When there are fixes to install, the site's build first runs `goodfellow update`:

1. It finds the newest fix for the site's release on npm: for a site on 0.4.1, the newest 0.4 release. Releases that can change how things work, such as 0.5, are only installed when an owner chooses one. Nothing is installed if automatic fixes are turned off, and releases the site went back from are left out. Overnight, it waits until a fix is two days old and leaves out any npm says is deprecated, so a release published by mistake, or by someone with a stolen npm token, can be taken back before sites install it; then it checks each of Goodfellow's packages' provenance, npm's signed record of where a release was built, and installs the fix only where Goodfellow's own release workflow built them all, checking again what npm actually installed before the site builds with it. **Install fixes now** installs a fix at once.
2. It updates every Goodfellow package to it, and the version of Puck that release uses. On a Next.js site, it also moves Next.js (`next`, with `eslint-config-next` and `@next/*` packages on the same release) to the release Goodfellow's Next.js sites use, where the site still has one Goodfellow chose for it; a site that chose its own release of Next.js, or a range, keeps it (see [Next.js sites](/docs/upgrading#nextjs-sites)). It also adds the `overrides` new sites' `package.json` has, which replace packages Goodfellow's dependencies bring in with releases that fix their security advisories, so `npm audit` doesn't list them.
3. It leaves blocks added from Goodfellow's block registry as they are, since the job that publishes the update never takes code that the site's packages could have written. When the release brings a newer version of one, the Blocks screen offers **Update** (see [Adding blocks](/docs/add-blocks#updating-blocks)), and a developer can run `npx goodfellow update --blocks` (`npx goodfellow-next update --blocks` on a Next.js site) instead.
4. It installs the packages, taking only what npm had a day after the release came out (or now, if that's sooner), so a package someone published, or took over, since then isn't installed into the site overnight, and builds the site. If either fails, every file goes back as it was, and the site is built as it was before.
5. If the site built, the update is published as one change, named "Update Goodfellow to …", which the site's version history shows.

When Goodfellow is already up to date but a Next.js site's Next.js isn't, as on the night after a site installs the first release that moves Next.js, the update moves only Next.js, as above, and publishes it as "Update Next.js to …". It waits until the Goodfellow release the site has installed is three days old, since the job that publishes it takes only what npm had three days before. Where the site's setup files can't be read, Next.js also waits, and the update says why, while Goodfellow itself is still updated.

On GitHub, the job that installs the update and builds the site can only read the repository, so packages it installs can't publish anything. A second job, which runs none of the site's code, publishes the change the first one made, and only if it changes nothing but what an update does (`package.json`, `package-lock.json`, `content/updates.json`, and the starter's own files a release brings, never any code of the site's, blocks included) and takes every new package from npm's registry, since the first job ran the site's code, which could have changed anything. GitLab and Bitbucket work the same way: on GitLab, a `publish` job publishes with a deploy key only it has, since GitLab gives every job in a project the same token; on Bitbucket, the steps that run the site's code may only read the repository, and the step after each publishes.

The rest of the build then puts the site online as usual, with the update if it worked.

Where the site's [content is kept in a repository of its own](/docs/content-repository), updates run in the code's repository instead, and the Updates screen follows them there, for people who can see it, when the config names the code repository.

## The Updates screen

- **Fixes:** when fixes are ready, **Install fixes now** installs them without waiting for the night.
- **Newer releases:** when a newer release is out, owners see **Update to …**, with a link to what's new. Read it first: a newer release can change how some things work. If the site's [theme](/docs/themes) doesn't say it works with that release, the screen says so, so you can check for a newer version of the theme first.
- **Install fixes automatically each night:** owners can turn this off to keep the site on the release it has, for example while something an update changed is looked into. Fixes are then only installed with **Install fixes now**.
- **Something stopped working?** Owners see **Go back to …**, which installs the release the site had before, as an update does: the site is checked to still build with it, and going back is published as one change, named "Go back to Goodfellow …". The release it went back from is skipped from then on, so the nightly update won't install it again, but it will install fixes that come after it.
- **Releases that won't be installed:** the releases the site went back from. **Allow … again** lets updates install one again.
- **Last update:** when the last update ran and what it did. If it didn't work, it says why: for example, the site didn't build with it, in which case a developer may need to look at the details. On a Next.js site whose setup files are from before updates moved Next.js, it also says that Next.js waits for them to be brought up to date ([Next.js sites](/docs/upgrading#nextjs-sites)), and where Next.js waits for a later night's update, it says that too.

These settings are kept in `content/updates.json`, so changing one is published like any other change, and shows in the site's version history.

On GitHub, installing an update or going back from the screen runs the site's workflow, which needs an owner's sign-in or [owner token](/docs/sign-in#inviting-and-removing-editors), which the screen asks for. Either can run workflows.

Right after a plugin is installed, the site's build first writes the list of the packages it installs (`package-lock.json`) and publishes it, before it installs any update. An update or a **Go back to …** asked for while that list is being written doesn't run, and the **Last update** stays as it was: ask for it again once the site has been rebuilt with the plugin.

## Turning it on

- **GitHub Pages:** the starter's workflow, `.github/workflows/deploy.yml`, checks each night already.
- **GitLab Pages:** the starter's `.gitlab-ci.yml` makes the update in its `prepare` job, which runs the site's code and so only commits, and publishes it in its `publish` job, which runs none of it, once it finds the update changes only what an update does: Goodfellow's, Puck's, and Next.js's versions in `package.json`, in `package-lock.json` only packages from npm, each its own tarball for its name and version or an address the lockfile already had for that package, under the name its place in the tree gives (an alias the lockfile didn't have before stops the update, for a developer to run), and the Next.js starter's admin pages and `vercel.json` only as the release it installs writes them, never as an earlier release did. It then writes `package-lock.json` again itself, from the one before and the update's `package.json`, with `npm install --package-lock-only --ignore-scripts`, which runs no package's code, so the lockfile it publishes holds only what npm would install for the update. Where the `prepare` job has to write the lockfile first, because `package.json` changed, it stops there: the nightly check tries again the next night, but an update or a **Go back to …** asked for from the Updates screen isn't kept for later, so ask for it again. **Turn on automatic updates** on the Updates screen sets up what that needs: a deploy key, **Goodfellow publishing**, that may publish to the main branch (**Settings → Repository → Deploy keys** and **Protected branches**, which lets deploy keys publish on GitLab's free plan from release 18.10), protecting the main branch for Developers where it wasn't; the key's private half as the `GOODFELLOW_DEPLOY_KEY` variable, masked, protected, and scoped to the `goodfellow-publish` environment, so only the `publish` job gets it (**Settings → CI/CD → Variables**); and a pipeline schedule that runs the check each night. It needs the Maintainer role in the site's project, and it turns off **Allow Git push requests to the repository**, which sites made before used for publishing. Turning updates on again makes a new key, and removes the old one. The `publish` job publishes over SSH, and trusts the key GitLab's server first shows it, unless the project has its SSH host keys in a `GOODFELLOW_SSH_KNOWN_HOSTS` variable, as `ssh-keyscan` writes them (`ssh-keyscan gitlab.com`, checked against the fingerprints GitLab publishes), when it publishes only to a server with one of those keys.
- **Cloudflare Pages and Workers:** a site made with Cloudflare Pages or Workers as its host has the same nightly check in its own setup files: on GitHub, `.github/workflows/deploy.yml`, which asks Cloudflare to rebuild the site through its deploy hook when it needs rebuilding and there's no update to publish; on GitLab, `.gitlab-ci.yml`, which **Turn on automatic updates** sets up as for GitLab Pages.
- **Netlify:** the same as Cloudflare Pages, with Netlify's build hook, `NETLIFY_BUILD_HOOK`. Each rebuild is a production deploy, which Netlify's free plan counts ([Netlify](/docs/hosts#netlify)), so leaving **Rebuilding overnight** on **Only when something changed** matters more there.
- **Bitbucket:** a site on Bitbucket has the nightly check in `bitbucket-pipelines.yml`, as the `update` pipeline, which asks Vercel to rebuild the site through its deploy hook when it needs rebuilding and there's no update to publish. **Turn on automatic updates** turns on Pipelines and adds a schedule that runs it each night (**Pipelines → Schedules**), which needs the Admin permission. Each check takes about a minute of the 50 build minutes Bitbucket's free plan has each month.
- **Sites made before the nightly check:** their setup files rebuild the site every night, and keep working; the Updates screen says so, in place of the choice. A developer can bring their setup files up to date from a copy made for the site's host and template, keeping their own changes, since updates can't change a site's workflows ([Upgrading an older site](/docs/upgrading#bringing-setup-files-up-to-date)). Sites whose [content is kept in a repository of its own](/docs/content-repository) rebuild every night for now.
- **Older sites, and sites on Vercel from GitHub or GitLab:** their build setup doesn't update Goodfellow, so the Updates screen says so. A developer can bring their setup files up to date from a copy made for the site's host and template ([Upgrading an older site](/docs/upgrading#bringing-setup-files-up-to-date)), taking its `deploy.yml` (a Next.js site's runs `goodfellow-next`) or `.gitlab-ci.yml` whole but for their own changes, since its jobs wait on each other: `build` checks `package-lock.json` before any of the site's code runs, and the lockfile jobs it starts write it for the commit `build` checked out, so a copy of only some jobs waits on ones that aren't there. Or they can run `npx goodfellow update` (`npx goodfellow-next update` on a Next.js site) and publish the result.

If something about updates doesn't work, see [Updates stopped](/docs/troubleshooting#updates-stopped).

## For developers

`goodfellow update` (or `goodfellow-next update` in a Next.js site) updates the site in its folder:

- `--to fixes`, the default, installs the newest fix for the site's release; `--to automatic` does the same unless `content/updates.json` turns automatic fixes off, once the fix is two days old, isn't deprecated, and every Goodfellow package's provenance says Goodfellow's release workflow built it, which is what the nightly build runs; `--to latest` installs the newest release; `--to 0.5.0` a release itself. `fixes`, `automatic`, and `latest` leave out the releases `content/updates.json` skips. A new minor release, such as 0.8.0 for a site on 0.7.x, is never a fix: when it's the only newer one, `goodfellow update` says so, and `--to latest` installs it.
- An older release, such as `--to 0.4.1` on a site with 0.4.3, goes back to it, and adds 0.4.3 to the releases `content/updates.json` skips, in the same change. Installing a skipped release by name stops skipping it.
- `--publish` commits and pushes the update to the site's main branch once the site has built with it. `--commit` only commits it, so a job that can't push can make it and another job, which runs none of the site's code, can push it, as the starter's workflow does; in GitHub Actions it sets the step's `commit` output to `true` when it made one. Without either, the files are left changed for you to look at.
- It prints a line starting `goodfellow-update`, which the admin panel reads in GitLab's log, and exits with an error when the update didn't work.

`goodfellow nightly` (or `goodfellow-next nightly`) says whether tonight's build is needed, and why, reading the live site's `goodfellow-build.json` from the Site address. `--mode`, or the `GOODFELLOW_NIGHTLY` variable, is `changed` (the default), `always` or `off`. In GitHub Actions it sets the step's `build` and `update` outputs to `true` or `false`; `--output <file>` adds them to a file instead, which the GitLab and Bitbucket setups read in their shell.
